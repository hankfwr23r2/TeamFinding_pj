import jwt from 'jsonwebtoken';

const DEV_JWT_SECRET = 'team-finding-dev-secret-change-me';

export function getJwtSecret() {
  return process.env.JWT_SECRET || DEV_JWT_SECRET;
}

export function signAuthToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

/**
 * Express middleware that authenticates requests using a Bearer JWT.
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  try {
    const payload = jwt.verify(token, getJwtSecret());
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
    };
    return next();
  } catch {
    return res.status(401).json({ message: 'Unauthorized' });
  }
}
