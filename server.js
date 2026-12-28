import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, 'public');
const distDir = path.join(__dirname, 'dist');
const staticDir = fs.existsSync(path.join(publicDir, 'index.html')) ? publicDir : distDir;
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();

app.use(express.static(staticDir));

app.use((req, res) => {
  const indexPath = path.join(staticDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  res.status(404).type('text/plain').send('index.html not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Lerone V4 static server listening on http://${HOST}:${PORT} (serving ${path.basename(staticDir)}/)`);
});
