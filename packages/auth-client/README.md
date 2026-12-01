# @mes/auth-client

管理端通过 `AuthClient` 登录、恢复会话、查询当前用户和退出。客户端使用调用方提供的 Axios 实例和登录接口，访问令牌只保存在内存中，刷新 Cookie 由浏览器发送。

令牌临近到期时会提前刷新。同一客户端同时需要刷新时共用一次请求。业务接口返回 `401 ACCESS_TOKEN_EXPIRED` 时，刷新后最多重发原请求一次。返回 `401 SESSION_REVOKED` 时，清除会话并通知同一浏览器中使用该会话的标签页。会话是否有效由[身份模块](../../apps/api/src/modules/identity/README.md)判断。
