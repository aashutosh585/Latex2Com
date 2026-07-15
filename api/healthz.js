import { healthzHandler } from "./_lib/proxy.js";

export default function handler(req, res) {
  return healthzHandler(req, res);
}
