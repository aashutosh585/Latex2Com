import { compileProxyHandler } from "./_lib/proxy.js";

export default async function handler(req, res) {
  return compileProxyHandler(req, res);
}
