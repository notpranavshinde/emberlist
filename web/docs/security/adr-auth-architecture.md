# Owner authentication

Google establishes identity with openid, email and profile. Only the configured owner subject may access the workspace. A missing allowlist fails closed. The dashboard has a separate client flow, cookie and email allowlist.

The browser sends an authorization code through a state-checked callback. The server obtains a verified profile, discards provider tokens and issues a 30-day encrypted Secure, HttpOnly, SameSite=Lax cookie. Previous cookies containing refresh tokens are invalid. Sign-out clears local cookies. OAuth state expires in ten minutes. Return paths must stay on the app origin outside the API.

Android uses Google authorization and sends its short-lived access token over HTTPS. The workspace endpoint sends the token in an Authorization header to Google's tokeninfo endpoint, checks expiry and the authorized Android app ID, then checks the owner subject. Neither tokens nor database credentials belong in logs. Require matching Origin on browser writes and bind every read and write to the authenticated subject.

See [server configuration](../../README.md).
