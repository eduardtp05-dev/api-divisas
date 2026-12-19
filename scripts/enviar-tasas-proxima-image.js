import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import dotenv from 'dotenv';
import puppeteer from 'puppeteer';
import { redis } from '../src/config/redis.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)) });

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// === CONFIGURACIÓN ===
const ARCHIVO_HTML = './tasas_sin_usdt.html';
const BOT_TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

function formatearBs(v) {
  const [e, d] = parseFloat(v).toFixed(2).split('.');
  return `${e.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
}

function fechaVE(fechasinformato) {

  const f = new Intl.DateTimeFormat('es-VE', {
    day: '2-digit', 
    month: 'short', 
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(fechasinformato));
  
  //const h = new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());

  console.log(`fecha sin formato: ${fechasinformato}   fecha con formato: ${f}`);
  return `${f}`;
}

let browser;
try {
  const cacheBcv = await redis.get('tasas:bcv:proxima');
  if (!cacheBcv) throw new Error('tasas:bcv está vacía o expiró en Redis');

  const datosBcv = JSON.parse(cacheBcv);
  
  const usd = formatearBs(datosBcv.dolar);
  const eur = formatearBs(datosBcv.euro);
  const fecha = fechaVE(datosBcv.vigente_desde);

  const rutaHtml = pathToFileURL(path.resolve(__dirname, ARCHIVO_HTML)).href;

  browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu', '--allow-file-access-from-files']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 500, height: 850, deviceScaleFactor: 3 });
  await page.goto(rutaHtml, { waitUntil: 'networkidle0' });

  await page.evaluate(async ({ usd, eur, fecha }) => {
    document.querySelector('.tarjeta-usd .valor-bs').textContent = usd;
    document.querySelector('.tarjeta-eur .valor-bs').textContent = eur;
    document.querySelector('.badge-actualizado').textContent = `Próxima • ${fecha}`;

    await Promise.all(
      Array.from(document.images).map(img =>
        img.complete ? Promise.resolve() : new Promise(r => { img.onload = img.onerror = r; })
      )
    );
    await document.fonts.ready;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, { usd, eur, fecha });

  const card = await page.$('#zona-captura');
  const png = await card.screenshot({ type: 'png' });

  const form = new FormData();
  form.append('chat_id', CHAT_ID);
  form.append('photo', new Blob([png], { type: 'image/png' }), 'tasas-bcv.png');
  form.append('parse_mode', 'HTML');
  form.append('caption', `📊 <b>Tasas Oficiales BCV — CambioExpress VZ</b>\n\n💵 <b>USD:</b> Bs. ${usd}\n💶 <b>EUR:</b> Bs. ${eur}\n\n🕒 <i>${fecha}</i>\n🏦 Fuente: Banco Central de Venezuela (BCV)`);

  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`, { method: 'POST', body: form });
  const json = await res.json();
  if (!json.ok) throw new Error(json.description);
  console.log('✅ Enviado a Telegram:', usd, eur);
} finally {
  if (browser) await browser.close();
  redis.disconnect();
}