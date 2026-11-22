import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  ArrowLeft,
  AlertCircle,
  Check,
  MapPin,
  Home,
  Compass,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';
import { InfoModalType } from './InfoModal';

type AuthStepMode = 'main' | 'signup' | 'facebook' | 'google' | 'apple';

export interface ExactCoordsPayload {
  lat: number;
  lng: number;
  accuracy?: number;
}

interface PendingLoginData {
  name: string;
  emailOrPhone: string;
  password?: string;
  authMethod: 'email' | 'phone';
  provider: string;
  rememberMe?: boolean;
}

interface LoginFormPageProps {
  onLoginSuccess: (userData: {
    name: string;
    emailOrPhone: string;
    password?: string;
    authMethod: 'email' | 'phone';
    provider: string;
    rememberMe?: boolean;
    locationCity?: string;
    coords?: ExactCoordsPayload;
    locationStatus?: 'granted' | 'denied' | 'unavailable';
  }) => void;
  onVisitAsVisitor?: () => void;
  onBackToHome: () => void;
  onOpenInfo?: (type: InfoModalType) => void;
}

const FacebookIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#1877F2" />
    <path
      d="M15.12 12.74l.38-2.46h-2.36V8.68c0-.67.33-1.33 1.39-1.33h1.07V5.25s-.98-.17-1.91-.17c-1.95 0-3.22 1.18-3.22 3.32v1.88H8.31v2.46h2.16v5.96c.43.07.88.1 1.33.1.45 0 .9-.03 1.33-.1v-5.96h1.99z"
      fill="#ffffff"
    />
  </svg>
);

const GoogleIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

const AppleIcon: React.FC = () => (
  <svg className="w-5 h-5 shrink-0 fill-white" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
  </svg>
);

export const LoginFormPage: React.FC<LoginFormPageProps> = ({
  onLoginSuccess,
  onVisitAsVisitor,
  onBackToHome,
  onOpenInfo,
}) => {
  const [stepMode, setStepMode] = useState<AuthStepMode>('main');
  const [authMethod, setAuthMethod] = useState<'email' | 'phone'>('email');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [emailOrPhone, setEmailOrPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe] = useState(true);
  const [userCoords, setUserCoords] = useState<ExactCoordsPayload | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [locationGateActive, setLocationGateActive] = useState(false);
  const [locationPhase, setLocationPhase] = useState<
    'requesting' | 'denied' | 'unavailable' | 'verified'
  >('requesting');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [pendingLogin, setPendingLogin] = useState<PendingLoginData | null>(null);

  const openStep = (next: AuthStepMode) => {
    setFormError(null);
    setResetNotice(null);
    setLocationGateActive(false);
    setLocationError(null);
    setPendingLogin(null);
    setStepMode(next);
  };

  // Location access is strictly requested AFTER signing in or signing up
  const promptExactLocation = (payload: PendingLoginData) => {
    setLocationGateActive(true);
    setLocationPhase('requesting');
    setLocationError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationPhase('unavailable');
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const exactCoords: ExactCoordsPayload = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        };
        setUserCoords(exactCoords);
        setLocationPhase('verified');
        setLocationError(null);
        setIsSubmitting(true);
        setTimeout(() => {
          setIsSubmitting(false);
          onLoginSuccess({
            ...payload,
            coords: exactCoords,
            locationStatus: 'granted',
          });
        }, 260);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationPhase('denied');
          setLocationError(
            'Location permission is required to find profiles nearby. Please tap Allow in your browser prompt or site settings, then tap "Allow Exact Location".'
          );
        } else {
          setLocationPhase('unavailable');
          setLocationError(
            'Unable to lock onto your exact GPS coordinates. Please tap "Allow Exact Location" to try again.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleVisitAsVisitor = () => {
    setFormError(null);
    setResetNotice(null);
    const visitorPayload: PendingLoginData = {
      name: 'Visitor',
      emailOrPhone: `visitor_${Math.floor(Math.random() * 90000 + 10000)}@web.visitor`,
      authMethod: 'email',
      provider: 'Visitor Web',
      rememberMe: true,
    };
    setPendingLogin(visitorPayload);
    promptExactLocation(visitorPayload);
    if (onVisitAsVisitor) {
      onVisitAsVisitor();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setResetNotice(null);

    if (!emailOrPhone.trim()) {
      setFormError(
        authMethod === 'phone' && (stepMode === 'main' || stepMode === 'signup')
          ? 'Please enter your phone number.'
          : 'Please enter your email address.'
      );
      return;
    }

    const isSocial = stepMode === 'facebook' || stepMode === 'google' || stepMode === 'apple';
    if (!isSocial && (!password.trim() || password.length < 6)) {
      setFormError('Password must be at least 6 characters.');
      return;
    }
    if (isSocial && password.trim() && password.length < 4) {
      setFormError('Password must be at least 4 characters.');
      return;
    }

    const derivedName =
      displayNameInput.trim() ||
      (emailOrPhone.includes('@')
        ? emailOrPhone.split('@')[0].replace(/[._]/g, ' ')
        : 'Member');

    const resolvedProvider =
      stepMode === 'google'
        ? 'Google'
        : stepMode === 'facebook'
        ? 'Facebook'
        : stepMode === 'apple'
        ? 'Apple'
        : stepMode === 'signup'
        ? authMethod === 'phone'
          ? 'Phone (Sign Up)'
          : 'Email (Sign Up)'
        : authMethod === 'phone'
        ? 'Phone'
        : 'Email';

    const payload: PendingLoginData = {
      name: derivedName || 'Member',
      emailOrPhone: emailOrPhone.trim(),
      password: password || undefined,
      authMethod: stepMode === 'main' || stepMode === 'signup' ? authMethod : 'email',
      provider: resolvedProvider,
      rememberMe,
    };

    setPendingLogin(payload);
    promptExactLocation(payload);
  };

  const providerLabel =
    stepMode === 'facebook'
      ? 'Facebook'
      : stepMode === 'google'
      ? 'Google'
      : stepMode === 'apple'
      ? 'Apple'
      : '';

  const isFormReady =
    emailOrPhone.trim().length > 0 &&
    (stepMode === 'google' || stepMode === 'facebook' || stepMode === 'apple'
      ? true
      : password.trim().length >= 6);

  return (
    <div className="min-h-[100dvh] w-full bg-[#09090b] text-white flex flex-col justify-between relative overflow-hidden select-none px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* Subtle dark atmospheric gradient */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#131316] via-[#09090b] to-[#050507]" />
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[220px] rounded-full bg-white/[0.03] blur-[90px]" />
      </div>

      {/* Top Bar: Subtle Explore/Home on left + Sign Up / Sign In on right */}
      <header className="relative z-20 w-full max-w-[420px] mx-auto flex items-center justify-between pt-1">
        {stepMode === 'google' || stepMode === 'facebook' || stepMode === 'apple' ? (
          <button
            type="button"
            onClick={() => openStep('main')}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-1 text-sm font-semibold text-neutral-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#ffce00]" />
            <span>Back</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-1 text-xs font-medium text-neutral-500 hover:text-neutral-200 transition-colors cursor-pointer"
            aria-label="Home"
          >
            <Home className="w-4 h-4" />
          </button>
        )}

        {!locationGateActive && (stepMode === 'main' || stepMode === 'signup') && (
          <button
            type="button"
            onClick={() => openStep(stepMode === 'main' ? 'signup' : 'main')}
            className="min-h-[40px] px-2 text-sm font-semibold text-[#ffce00] hover:text-[#ffe14d] transition-colors cursor-pointer"
          >
            {stepMode === 'main' ? 'Sign Up' : 'Sign In'}
          </button>
        )}
      </header>

      {/* Main Auth Stack */}
      <main className="relative z-10 w-full max-w-[390px] mx-auto flex-1 flex flex-col justify-center py-6">
        {stepMode === 'main' && (
          <div className="mb-6">
            <button
              type="button"
              onClick={handleVisitAsVisitor}
              className="w-full h-12 rounded-full bg-[#1e1e22] hover:bg-[#28282d] active:scale-[0.99] border border-white/10 text-white font-semibold text-[15px] transition-all cursor-pointer flex items-center justify-center gap-2.5 shadow-lg"
            >
              <Compass className="w-5 h-5 text-[#ffce00] shrink-0" />
              <span>Visit Web as a Visitor</span>
            </button>
          </div>
        )}

        {/* Centered Brand Logo & Wordmark matching mobile Sign-In screen */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <GrindrLogo iconOnly size={30} color="#ffce00" />
          <span className="text-[32px] font-extrabold tracking-tight text-white leading-none font-display">
            Grindr
          </span>
        </div>

        {locationGateActive && pendingLogin ? (
          /* Post–Sign-In / Sign-Up Location Permission Gate */
          <div className="w-full bg-[#141417] border border-white/15 rounded-3xl p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-4">
              <button
                type="button"
                onClick={() => {
                  setLocationGateActive(false);
                  setLocationError(null);
                }}
                className="flex items-center gap-1.5 text-xs font-bold text-neutral-300 hover:text-white py-1 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-[#ffce00]" />
                <span>Back</span>
              </button>

              <span className="text-[11px] font-bold tracking-wider uppercase text-[#ffce00]">
                Location Access
              </span>
            </div>

            <div className="flex flex-col items-center text-center">
              <div className="relative my-3">
                <div className="w-16 h-16 rounded-2xl bg-[#ffce00]/15 border border-[#ffce00]/35 flex items-center justify-center text-[#ffce00]">
                  {locationPhase === 'verified' ? (
                    <Check className="w-8 h-8 text-emerald-400" />
                  ) : (
                    <MapPin className="w-8 h-8 animate-bounce" />
                  )}
                </div>
                {locationPhase === 'requesting' && (
                  <div className="absolute inset-0 rounded-2xl border-2 border-[#ffce00]/35 animate-ping pointer-events-none" />
                )}
              </div>

              <h2 className="text-xl font-bold text-white tracking-tight mt-1">
                {locationPhase === 'verified'
                  ? 'Location Verified'
                  : 'Allow Location Access'}
              </h2>

              <p className="text-xs text-neutral-300 mt-1.5 leading-relaxed max-w-[280px]">
                {locationPhase === 'verified'
                  ? 'Your exact location is confirmed. Opening nearby profiles...'
                  : 'Tap Allow in your browser prompt to find guys nearby and finish signing in.'}
              </p>

              {locationPhase === 'requesting' && (
                <div className="mt-4 w-full p-3 bg-white/5 border border-white/10 rounded-2xl text-xs text-neutral-200 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 text-[#ffce00] animate-spin shrink-0" />
                  <span>Waiting for browser location permission...</span>
                </div>
              )}

              {locationPhase === 'verified' && userCoords && (
                <div className="mt-4 w-full p-3 bg-emerald-950/50 border border-emerald-500/35 rounded-2xl text-xs text-emerald-200 flex items-center justify-center gap-2">
                  <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Coordinates locked ({userCoords.lat.toFixed(4)}, {userCoords.lng.toFixed(4)})
                    {typeof userCoords.accuracy === 'number' ? ` · ±${userCoords.accuracy}m` : ''}
                  </span>
                </div>
              )}

              {locationError && (
                <div className="mt-4 w-full p-3 bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-2xl text-xs flex items-start gap-2 text-left">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <span>{locationError}</span>
                </div>
              )}

              <div className="w-full space-y-2.5 mt-5">
                {locationPhase !== 'verified' && (
                  <button
                    type="button"
                    onClick={() => promptExactLocation(pendingLogin)}
                    className="w-full h-12 rounded-full bg-[#ffce00] hover:bg-[#f2c300] active:scale-[0.99] text-[#18181b] font-bold text-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>
                      {locationPhase === 'requesting'
                        ? 'Prompt Location Again'
                        : 'Allow Exact Location'}
                    </span>
                  </button>
                )}

                {(locationPhase === 'denied' || locationPhase === 'unavailable') && (
                  <button
                    type="button"
                    onClick={() =>
                      onLoginSuccess({
                        ...pendingLogin,
                        locationStatus: locationPhase,
                      })
                    }
                    className="w-full py-2 text-[11px] font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Continue without exact GPS
                  </button>
                )}
              </div>

              <div className="mt-5 pt-3.5 w-full border-t border-white/10 flex items-center justify-center gap-2 text-[11px] text-neutral-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Nearby radar access</span>
              </div>
            </div>
          </div>
        ) : stepMode === 'google' || stepMode === 'facebook' || stepMode === 'apple' ? (
          /* Social Provider Sign-In Step */
          <div className="w-full space-y-5 animate-in fade-in duration-150">
            <div className="flex items-center justify-center gap-2.5 text-base font-semibold text-white pb-2 border-b border-white/10">
              {stepMode === 'google' && <GoogleIcon />}
              {stepMode === 'facebook' && <FacebookIcon />}
              {stepMode === 'apple' && <AppleIcon />}
              <span>Sign In With {providerLabel}</span>
            </div>

            {formError && (
              <div className="p-3 bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-2xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="border-b border-white/20 focus-within:border-white transition-colors">
                <input
                  type="email"
                  value={emailOrPhone}
                  onChange={(e) => setEmailOrPhone(e.target.value)}
                  placeholder={
                    stepMode === 'google'
                      ? 'Google email address'
                      : stepMode === 'apple'
                      ? 'Apple ID email'
                      : 'Facebook email or phone'
                  }
                  className="w-full bg-transparent py-3 text-[15px] text-white placeholder-neutral-400 focus:outline-none"
                  autoFocus
                  required
                />
              </div>

              <div className="relative border-b border-white/20 focus-within:border-white transition-colors">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (optional)"
                  className="w-full bg-transparent py-3 pr-10 text-[15px] text-white placeholder-neutral-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 mt-4 rounded-full bg-[#ffce00] hover:bg-[#f2c300] active:scale-[0.99] text-black font-bold text-[15px] transition-all cursor-pointer flex items-center justify-center"
              >
                {isSubmitting ? 'Signing In...' : `Continue With ${providerLabel}`}
              </button>
            </form>
          </div>
        ) : (
          /* Primary Email / Phone Sign-In & Sign-Up Screen matching screenshot */
          <div className="w-full">
            {/* Email | Phone Underline Tabs */}
            <div className="grid grid-cols-2 border-b border-white/15 mb-4">
              <button
                type="button"
                onClick={() => {
                  setAuthMethod('email');
                  setFormError(null);
                }}
                className={`py-3 text-sm font-semibold text-center relative transition-colors cursor-pointer ${
                  authMethod === 'email' ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Email
                {authMethod === 'email' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-white rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMethod('phone');
                  setFormError(null);
                }}
                className={`py-3 text-sm font-semibold text-center relative transition-colors cursor-pointer ${
                  authMethod === 'phone' ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                Phone
                {authMethod === 'phone' && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-white rounded-full" />
                )}
              </button>
            </div>

            {formError && (
              <div className="mb-3 p-3 bg-rose-950/60 border border-rose-500/40 text-rose-200 rounded-2xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{formError}</span>
              </div>
            )}

            {resetNotice && (
              <div className="mb-3 p-3 bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 rounded-2xl text-xs flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{resetNotice}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-1">
              {stepMode === 'signup' && (
                <div className="border-b border-white/15 focus-within:border-white/80 transition-colors">
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="Display Name"
                    className="w-full bg-transparent py-3.5 text-[15px] text-white placeholder-neutral-400 focus:outline-none"
                  />
                </div>
              )}

              <div className="border-b border-white/15 focus-within:border-white/80 transition-colors">
                <input
                  type={authMethod === 'phone' ? 'tel' : 'email'}
                  value={emailOrPhone}
                  onChange={(e) => setEmailOrPhone(e.target.value)}
                  placeholder={authMethod === 'phone' ? 'Phone' : 'Email'}
                  className="w-full bg-transparent py-3.5 text-[15px] text-white placeholder-neutral-400 focus:outline-none"
                  required
                />
              </div>

              <div className="relative border-b border-white/15 focus-within:border-white/80 transition-colors">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full bg-transparent py-3.5 pr-10 text-[15px] text-white placeholder-neutral-400 focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="pt-5">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`w-full h-12 rounded-full font-semibold text-[15px] transition-all cursor-pointer flex items-center justify-center active:scale-[0.99] ${
                    isFormReady
                      ? 'bg-[#ffce00] hover:bg-[#f2c300] text-black font-bold'
                      : 'bg-[#222226] hover:bg-[#2c2c31] text-neutral-300'
                  }`}
                >
                  {isSubmitting
                    ? 'Please wait...'
                    : stepMode === 'signup'
                    ? 'Sign Up'
                    : 'Login'}
                </button>
              </div>
            </form>

            {/* Centered Forgot Password? */}
            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setResetNotice(
                    emailOrPhone.trim()
                      ? `If an account matches ${emailOrPhone.trim()}, reset instructions have been sent.`
                      : 'Enter your email or phone above first to reset your password.'
                  );
                }}
                className="text-sm font-semibold text-white hover:text-[#ffce00] transition-colors cursor-pointer py-1"
              >
                Forgot Password?
              </button>
            </div>

            {/* Social Sign-In Pills */}
            <div className="mt-7 space-y-3">
              <button
                type="button"
                onClick={() => openStep('google')}
                className="w-full h-12 rounded-full bg-[#1e1e22] hover:bg-[#28282d] active:scale-[0.99] border border-white/5 text-white font-semibold text-[15px] transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <GoogleIcon />
                <span>Sign In With Google</span>
              </button>

              <button
                type="button"
                onClick={() => openStep('facebook')}
                className="w-full h-12 rounded-full bg-[#1e1e22] hover:bg-[#28282d] active:scale-[0.99] border border-white/5 text-white font-semibold text-[15px] transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <FacebookIcon />
                <span>Sign In With Facebook</span>
              </button>

              <button
                type="button"
                onClick={() => openStep('apple')}
                className="w-full h-12 rounded-full bg-[#1e1e22] hover:bg-[#28282d] active:scale-[0.99] border border-white/5 text-white font-semibold text-[15px] transition-all cursor-pointer flex items-center justify-center gap-2.5"
              >
                <AppleIcon />
                <span>Sign In With Apple</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Quiet Legal Footer */}
      <footer className="relative z-10 w-full max-w-[390px] mx-auto text-center pt-2">
        <p className="text-[11px] text-neutral-500 leading-relaxed">
          By continuing, you agree to our{' '}
          <button
            type="button"
            onClick={() => onOpenInfo?.('terms')}
            className="text-neutral-300 underline underline-offset-2 hover:text-[#ffce00] cursor-pointer"
          >
            Terms
          </button>{' '}
          &amp;{' '}
          <button
            type="button"
            onClick={() => onOpenInfo?.('privacy')}
            className="text-neutral-300 underline underline-offset-2 hover:text-[#ffce00] cursor-pointer"
          >
            Privacy Policy
          </button>
          .
        </p>
        <p className="text-[11px] text-neutral-500 mt-2">
          <a
            href="https://MyEscort.Network"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#ffce00] transition-colors underline underline-offset-2"
          >
            MyEscort.Network - Free Escort Ads Directory
          </a>
        </p>
      </footer>
    </div>
  );
};
