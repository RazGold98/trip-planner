/** What we put inside the JWT. `sub` = the user's Mongo _id as a string. */
export interface JwtPayload {
  sub: string;
  email: string;
}

/** What JwtStrategy attaches to request.user after a valid token. */
export interface AuthUser {
  id: string;
  email: string;
}

/** Response body of POST /auth/register and POST /auth/login. */
export interface AuthTokenResponse {
  accessToken: string;
}
