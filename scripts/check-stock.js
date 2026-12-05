// Vérifie que le fichier stock est bien lu :  npm run check-stock [-- "plaquettes" Dacia Logan 2015]
import { config } from "../src/config.js";
import { Stock } from "../src/stock.js";

const stock = new Stock(config.stockFile);
const items = await stock.ensureLoaded();
console.log(`${items.length} articles lus depuis ${stock.file}`);
console.table(items.slice(0, 5).map(({ reference, designation, brand, model, years, price, quantity }) => ({ reference, designation, brand, model, years, price, quantity })));
const [query, brand, model, year] = process.argv.slice(2);
if (query) console.table(await stock.search({ query, brand, model, year: year && Number(year) }));
