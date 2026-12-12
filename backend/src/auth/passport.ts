import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { prisma } from '../config/db';
import { env } from '../config/env';

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  passport.use(new GoogleStrategy({
    clientID: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    callbackURL: env.GOOGLE_CALLBACK_URL,
  }, async (_accessToken, _refreshToken, profile, done) => {
    try {
      const email = profile.emails?.[0]?.value;
      if (!email) return done(new Error('Google account did not provide an email address'));
      const user = await prisma.user.upsert({
        where: { googleId: profile.id },
        update: {
          email,
          name: profile.displayName || email,
          avatar: profile.photos?.[0]?.value,
        },
        create: {
          googleId: profile.id,
          email,
          name: profile.displayName || email,
          avatar: profile.photos?.[0]?.value,
        },
      });
      done(null, { id: user.id, email: user.email, name: user.name, avatar: user.avatar });
    } catch (error) {
      done(error as Error);
    }
  }));
}

passport.serializeUser((user, done) => done(null, (user as Express.User).id));
passport.deserializeUser(async (id: string, done) => {
  try {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, name: true, avatar: true } });
    done(null, user ?? false);
  } catch (error) {
    done(error);
  }
});

export default passport;