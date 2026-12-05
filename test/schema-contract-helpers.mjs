import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

// This test helper covers the keywords in the report schema and fails on unsupported ones.
const keywords = new Set([
  "$schema", "$defs", "$ref", "title", "description", "type", "enum", "const", "pattern",
  "minimum", "maximum", "exclusiveMinimum", "minLength", "maxLength", "minItems", "maxItems", "uniqueItems", "items", "prefixItems",
  "required", "properties", "minProperties", "additionalProperties", "dependentRequired",
  "allOf", "anyOf", "if", "then", "else", "not",
]);

export function schemaDefinition(document, reference) {
  const key = /^#\/\$defs\/([^/]+)$/.exec(reference)?.[1];
  assert.ok(key && Object.hasOwn(document.$defs, key), `Unresolved schema reference ${reference}`);
  return document.$defs[key];
}

export function schemaProblem(document, node, value, path = "$") {
  for (const key of Object.keys(node)) assert.ok(keywords.has(key), `Unsupported schema keyword ${key} at ${path}`);
  const check = (child, data = value, childPath = path) => schemaProblem(document, child, data, childPath);
  if (node.$ref) {
    const problem = check(schemaDefinition(document, node.$ref));
    if (problem) return problem;
  }
  const array = Array.isArray(value);
  const object = value !== null && typeof value === "object" && !array;
  const types = {
    array, object, string: typeof value === "string", integer: Number.isInteger(value),
    boolean: typeof value === "boolean", number: Number.isFinite(value),
  };
  if (node.type) {
    assert.ok(Object.hasOwn(types, node.type), `Unsupported schema type ${node.type} at ${path}`);
    if (!types[node.type]) return `${path} must be ${node.type}`;
  }
  if (node.enum && !node.enum.some((choice) => isDeepStrictEqual(choice, value))) return `${path} does not match enum`;
  if (Object.hasOwn(node, "const") && !isDeepStrictEqual(node.const, value)) return `${path} does not match const`;
  if (typeof value === "string" && node.pattern !== undefined && !new RegExp(node.pattern, "u").test(value)) {
    return `${path} does not match pattern`;
  }
  if (typeof value === "string" && ([...value].length < node.minLength || [...value].length > node.maxLength)) {
    return `${path} has an invalid length`;
  }
  if (typeof value === "number" && (value < node.minimum || value > node.maximum || value <= node.exclusiveMinimum)) {
    return `${path} is out of range`;
  }

  if (array) {
    if (value.length < node.minItems || value.length > node.maxItems) return `${path} has an invalid item count`;
    if (node.uniqueItems && value.some((item, index) => value.slice(0, index).some((prior) => isDeepStrictEqual(item, prior)))) {
      return `${path} has duplicate items`;
    }
    if (node.items || node.prefixItems) {
      for (const [index, item] of value.entries()) {
        const rule = node.prefixItems?.[index] ?? node.items;
        if (!rule) continue;
        const problem = check(rule, item, `${path}[${index}]`);
        if (problem) return problem;
      }
    }
  }
  if (object) {
    if (Object.keys(value).length < node.minProperties) return `${path} has too few properties`;
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) return `${path}.${key} is required`;
    }
    for (const [key, dependencies] of Object.entries(node.dependentRequired ?? {})) {
      if (!Object.hasOwn(value, key)) continue;
      for (const dependency of dependencies) {
        if (!Object.hasOwn(value, dependency)) return `${path}.${dependency} is required with ${key}`;
      }
    }
    for (const [key, data] of Object.entries(value)) {
      const properties = node.properties ?? {};
      if (Object.hasOwn(properties, key)) {
        const problem = check(properties[key], data, `${path}.${key}`);
        if (problem) return problem;
      } else if (node.additionalProperties === false) return `${path}.${key} is not allowed`;
    }
  }
  for (const child of node.allOf ?? []) {
    const problem = check(child);
    if (problem) return problem;
  }
  if (node.anyOf && !node.anyOf.some((child) => !check(child))) return `${path} matches no allowed schema branch`;
  if (node.not && !check(node.not)) return `${path} matches a forbidden schema branch`;
  const conditional = node.if && (check(node.if) ? node.else : node.then);
  return conditional ? check(conditional) : null;
}
