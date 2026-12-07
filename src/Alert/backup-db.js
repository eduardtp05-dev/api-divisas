import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

// Ruta absoluta al .env de la raíz del proyecto (independiente del cwd, ej. cron)
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const execAsync = promisify(exec);



const TOKEN = process.env.TELEGRAM_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

const dbPath = '/root/tasas.db';
const backupPath = `/root/backup_${Date.now()}.db`;

async function hacerRespaldo() {
  try {
    if (!TOKEN || !CHAT_ID) {
      throw new Error('Faltan TELEGRAM_TOKEN o TELEGRAM_CHAT_ID en las variables de entorno.');
    }

    // 1. Copia en caliente asíncrona con sqlite3
    await execAsync(`sqlite3 "${dbPath}" ".backup '${backupPath}'"`);

    // 2. openAsBlob maneja el archivo como Blob desde el disco de forma eficiente
    const fileBlob = await fs.openAsBlob(backupPath);

    const formData = new FormData();
    formData.append('chat_id', CHAT_ID);
    formData.append('caption', `📦 Respaldo DB - ${new Date().toLocaleString('es-VE')}`);
    formData.append('document', fileBlob, 'database.db');

    // 3. Envío a Telegram con fetch nativo
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, {
      method: 'POST',
      body: formData
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Telegram API Error: ${errorText}`);
    }
    
    console.log('Respaldo enviado a Telegram correctamente.');

  } catch (err) {
    console.error('Error en el respaldo:', err.message);
    console.error('Error detallado:', err.cause || err.message || err);
  } finally {
    // Limpieza segura del archivo temporal
    try {
      if (fs.existsSync(backupPath)) {
        fs.unlinkSync(backupPath);
      }
    } catch (cleanupErr) {
      console.error('No se pudo eliminar el archivo temporal de respaldo:', cleanupErr);
    }
  }
}

//Ejecutar lo anterior
hacerRespaldo();