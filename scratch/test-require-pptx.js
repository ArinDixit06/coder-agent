import { createRequire } from "module";
const require = createRequire(import.meta.url);
const pptxgen = require("pptxgenjs");
console.log("Required pptxgen successfully:", pptxgen);
const pres = new pptxgen();
console.log("Created pres:", pres);
