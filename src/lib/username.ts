// People sign in with a username (lowercase letters, digits, dot, dash, underscore).
export const normalizeUsername = (u: string) => u.trim().toLowerCase();
export const isValidUsername = (u: string) => /^[a-z0-9][a-z0-9._-]{2,29}$/.test(normalizeUsername(u));
export const MIN_PASSWORD = 10;
