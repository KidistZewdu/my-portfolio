import 'dotenv/config';
import {getApplication} from './app.js';

const app = await getApplication();
const port = Number(process.env.PORT) || 3002;
app.listen(port, '127.0.0.1', () => console.log(`API running on http://127.0.0.1:${port}`));
