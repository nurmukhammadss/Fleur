// Sends due notifications using your .env, and prints the result.
import { flush } from './api/_notify.js';
console.log(await flush(10));
