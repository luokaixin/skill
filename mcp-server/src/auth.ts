import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

function tokensEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function isAuthorized(header: string | undefined, accessTokens: string[]): boolean {
  if (!header?.startsWith("Bearer ")) {
    return false;
  }
  const presentedToken = header.slice("Bearer ".length).trim();
  if (!presentedToken) {
    return false;
  }
  return accessTokens.some((token) => tokensEqual(presentedToken, token));
}

/** MCP 端点统一鉴权，健康检查不经过此中间件。 */
export function requireBearerToken(accessTokens: string[]): RequestHandler {
  return (request, response, next) => {
    if (!isAuthorized(request.header("authorization"), accessTokens)) {
      response
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ error: { code: "UNAUTHORIZED", message: "MCP 访问凭据无效" } });
      return;
    }
    next();
  };
}
