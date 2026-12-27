/*
 * Stands in for @embabel/realm-types when the classes in wasm/ are run under plain Node: the host's
 * guest shim defines Entity itself, so all a test needs is a base class to extend and a `@Reads()` that
 * does nothing. Node strips types but has no decorators, so `@Reads()` is blanked from the realm's
 * source before it is parsed, as the host's own build does.
 */
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === "@embabel/realm-types") return { url: "data:text/javascript,export class Entity {} export const Reads = () => () => {}", shortCircuit: true };
  return next(specifier, context);
}
export async function load(url, context, next) {
  const loaded = await next(url, context);
  if (!/\\/wasm\\/[^/]+\\.ts$/.test(url)) return loaded;
  return { ...loaded, source: String(loaded.source).replace(/@Reads\\s*\\(\\s*\\)/g, (d) => " ".repeat(d.length)) };
}`));
