// Thin compatibility barrel: active classification lives in ./domain/trainee-classification.js;
// legacy Google Sheets fallback lives in ./legacy/trainee-gsheet-fallback.js.
export { getUserType } from "./domain/trainee-classification.js";
export * from "./legacy/trainee-gsheet-fallback.js";
