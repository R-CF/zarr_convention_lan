import Ajv2020 from "ajv/dist/2020.js";
import fs from "fs";

// Read command line arguments
const schemaPath = process.argv[2];
const dataPath = process.argv[3];
const mdjPath = process.argv[4]; // optional local copy of ISO/TR 19115-4 mdj.json

if (!schemaPath || !dataPath) {
  console.error("Usage: node validate.js <schema.json> <data.json> [mdj.json]");
  process.exit(1);
}

// Read files
const schema = JSON.parse(fs.readFileSync(schemaPath, "utf8"));
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));

// ISO/TR 19115-4 schema providing PT_Locale: local copy if given, else fetched
const MDJ_ID = "https://schemas.isotc211.org/json/19115/-4/mdj/1.0.0/mdj.json";
let mdj;
if (mdjPath) {
  mdj = JSON.parse(fs.readFileSync(mdjPath, "utf8"));
} else {
  const res = await fetch(MDJ_ID);
  if (!res.ok) {
    console.error(`Cannot fetch ${MDJ_ID}: HTTP ${res.status}`);
    process.exit(1);
  }
  mdj = await res.json();
}

// Validate against the schema
const ajv = new Ajv2020({ allErrors: true });
ajv.addKeyword("$anchor"); // Ajv resolves $anchor but does not register it as a keyword in strict mode
ajv.addSchema(mdj);
const validate = ajv.compile(schema);
let errors = validate(data) ? [] : validate.errors;

// Cross-reference rules that JSON Schema cannot express (only once the schema check passed)
if (errors.length === 0) {
  const attrs = data.attributes;
  const ids = (attrs["lan:otherLocale"] ?? []).map((loc) => loc.id);
  const declared = new Set(ids);
  if (declared.size !== ids.length)
    errors.push({
      instancePath: "/attributes/lan:otherLocale",
      message: "locale ids must be unique",
    });

  // Every lan:freeText, at any depth, refers to string members, or arrays with string elements,
  // of the object that contains it
  const esc = (k) => k.replace(/~/g, "~0").replace(/\//g, "~1");
  const walk = (obj, path) => {
    if (Array.isArray(obj)) {
      obj.forEach((v, i) => walk(v, `${path}/${i}`));
      return;
    }
    if (obj === null || typeof obj !== "object") return;
    for (const [name, texts] of Object.entries(obj["lan:freeText"] ?? {})) {
      const ftPath = `${path}/lan:freeText/${esc(name)}`;
      const value = obj[name];
      let maps; // [locale map, its path], skipping null entries
      if (Array.isArray(texts)) {
        if (!Array.isArray(value) || value.length !== texts.length) {
          errors.push({
            instancePath: ftPath,
            message: "must name an array member of the same object with the same length",
          });
          maps = [];
        } else {
          maps = texts.flatMap((t, i) => (t === null ? [] : [[t, `${ftPath}/${i}`]]));
          texts.forEach((t, i) => {
            if (t !== null && typeof value[i] !== "string")
              errors.push({
                instancePath: `${ftPath}/${i}`,
                message: "must be null where the array element is not a string",
              });
          });
        }
      } else {
        if (typeof value !== "string")
          errors.push({
            instancePath: ftPath,
            message: "must name a string member of the same object",
          });
        maps = [[texts, ftPath]];
      }
      for (const [map, p] of maps)
        for (const id of Object.keys(map))
          if (!declared.has(id))
            errors.push({
              instancePath: `${p}/${esc(id)}`,
              message: "locale id must be declared in lan:otherLocale",
            });
    }
    for (const [k, v] of Object.entries(obj))
      if (k !== "lan:freeText") walk(v, `${path}/${esc(k)}`);
  };
  walk(attrs, "/attributes");
}

if (errors.length === 0) {
  console.log("✅ Validation successful!");
  process.exit(0);
} else {
  console.log("❌ Validation failed!");
  console.log(JSON.stringify(errors, null, 2));
  process.exit(1);
}
