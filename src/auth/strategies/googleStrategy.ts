import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, VerifyCallback } from 'passport-google-oauth20';
import { AuthService } from '../authService.js';

@Injectable()
export class GoogleStrategy extends PassportStrategy(Strategy, 'google') {
  constructor(private readonly authService: AuthService) {
    super({
      // Placeholders keep the app booting when Google sign-in isn't configured;
      // /auth/google then fails at Google instead of crashing the whole API.
      clientID: process.env.GOOGLE_CLIENT_ID || 'google-oauth-not-configured',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'google-oauth-not-configured',
      callbackURL: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/auth/google/callback',
      scope: ['email', 'profile'],
    });
  }

  async validate(accessToken: string, refreshToken: string, profile: any, done: VerifyCallback): Promise<any> {
    try {
      const email = profile.emails?.[0]?.value?.toLowerCase();
      const name = profile.displayName || [profile.name?.givenName, profile.name?.familyName].filter(Boolean).join(' ') || email || 'Google User';
      const providerId = profile.id;

      const user = await this.authService.findOrCreateGoogleUser({
        email,
        name,
        providerId,
      });

      done(null, user);
    } catch (err) {
      done(err as Error, false);
    }
  }
}
