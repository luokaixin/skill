/** 可向调用方返回的稳定错误，不包含 GitHub 凭据或内部响应。 */
export class GatewayError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

export function toGatewayError(error: unknown): GatewayError {
  if (error instanceof GatewayError) {
    return error;
  }

  // 未预期错误只记录服务端细节，对调用方隐藏内部实现。
  console.error("Skill Gateway 未预期错误", error);
  return new GatewayError(500, "INTERNAL_ERROR", "服务暂时不可用");
}
