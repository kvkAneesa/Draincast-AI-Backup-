import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Shield, Waves, Cpu, MapPin, AlertCircle, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api, getApiErrorMessage } from '../services/api';
import { BrandLogo } from '../components/common/BrandLogo';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const registerSchema = z.object({
  name: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Minimum 8 characters')
    .regex(/[A-Z]/, 'Include at least one uppercase letter')
    .regex(/[a-z]/, 'Include at least one lowercase letter')
    .regex(/[0-9]/, 'Include at least one digit'),
  department: z.string().optional(),
});

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

export function LoginPage() {
  const { login, register: registerUser, user } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [showPass, setShowPass] = useState(false);
  const [showRegPass, setShowRegPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoDirectory, setDemoDirectory] = useState<Array<{ name: string; email: string; role: string }>>([]);

  useEffect(() => {
    if (user) navigate('/dashboard', { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    api
      .get('/auth/demo-info')
      .then((res) => {
        if (res.data?.data?.demoModeEnabled) {
          setDemoDirectory(res.data.data.accounts || []);
        }
      })
      .catch(() => {});
  }, []);

  const loginForm = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });
  const registerForm = useForm<RegisterForm>({ resolver: zodResolver(registerSchema) });

  const onLoginSubmit = async (values: LoginForm) => {
    setError(null);
    setSubmitting(true);
    try {
      await login(values.email, values.password);
      navigate('/dashboard');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to sign in. Please check your credentials.'));
    } finally {
      setSubmitting(false);
    }
  };

  const onRegisterSubmit = async (values: RegisterForm) => {
    setError(null);
    setSubmitting(true);
    try {
      await registerUser(values);
      navigate('/dashboard');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Registration failed.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="dc-login min-h-screen grid lg:grid-cols-12">
      {/* Left Enterprise Identity Panel */}
      <div className="lg:col-span-5 dc-intro text-[#1c274f] lg:m-4 lg:rounded-3xl p-8 sm:p-12 flex flex-col justify-between">
        <div>
          <BrandLogo dark={false} />
          <div className="mt-10">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#2a44a3]">
              Smart City AIoT Infrastructure
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#1c274f] leading-tight">
              Predictive Urban Drainage Intelligence &amp; Decision Support
            </h1>
            <p className="mt-4 text-sm text-[#273d81] leading-relaxed">
              Detect Abnormal Drain Behaviour. Predict Local Risk. Prioritise Action.
            </p>
          </div>

          <div className="mt-8 space-y-4">
            {[
              {
                icon: Cpu,
                title: 'Calibrated ESP32 Telemetry',
                desc: 'Authenticated JSN-SR04T ultrasonic & moisture ingestion with strict provenance tracking.',
              },
              {
                icon: Waves,
                title: 'Explainable Risk Scoring',
                desc: 'Transparent weighted factor breakdown with safe INSUFFICIENT DATA handling.',
              },
              {
                icon: MapPin,
                title: 'Geospatial Digital Twin & Field Ops',
                desc: 'Interactive Leaflet GIS map connected directly to alerts, citizen reports, and officer tasks.',
              },
            ].map((item) => (
              <div key={item.title} className="flex items-start gap-3 rounded-xl bg-white p-3.5 border border-slate-200">
                <div className="mt-0.5 rounded-lg bg-[#deeafb] p-2 text-[#2a44a3]">
                  <item.icon className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#1c274f]">{item.title}</h2>
                  <p className="mt-0.5 text-xs text-[#273d81]">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>Team AQUA KAVACHA AI</span>
          <span>SENSE &rarr; ANALYSE &rarr; ASSESS &rarr; VERIFY &rarr; ACT</span>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="dc-card p-6 sm:p-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-2xl font-semibold text-[#102A43]">
                  {mode === 'login' ? 'Sign in to Command Platform' : 'Create Citizen Account'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {mode === 'login'
                    ? 'Role-based JWT authentication with full audit logging'
                    : 'Public registration provisions Citizen access'}
                </p>
              </div>
              <Shield className="h-5 w-5 text-[#3666da]" />
            </div>

            {/* Mode Switch */}
            <div className="mt-4 grid grid-cols-2 rounded-full bg-[#f0f6fe] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-full py-2 transition-colors ${
                  mode === 'login' ? 'bg-white text-[#102A43] shadow-sm' : 'text-slate-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded-full py-2 transition-colors ${
                  mode === 'register' ? 'bg-white text-[#102A43] shadow-sm' : 'text-slate-600'
                }`}
              >
                Register (Citizen)
              </button>
            </div>

            {error && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-lg border border-[#DC4545]/30 bg-red-50 p-3 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="mt-5 space-y-4">
                <div>
                  <label className="dc-label" htmlFor="login-email">
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    placeholder="name@municipality.org"
                    aria-invalid={Boolean(loginForm.formState.errors.email)}
                    aria-describedby={loginForm.formState.errors.email ? 'login-email-err' : undefined}
                    className="dc-input"
                    {...loginForm.register('email')}
                  />
                  {loginForm.formState.errors.email && (
                    <p id="login-email-err" className="mt-1 text-xs text-[#DC4545]">
                      {loginForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="dc-label" htmlFor="login-password">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      aria-invalid={Boolean(loginForm.formState.errors.password)}
                      aria-describedby={loginForm.formState.errors.password ? 'login-pass-err' : undefined}
                      className="dc-input pr-10"
                      {...loginForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-pressed={showPass}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p id="login-pass-err" className="mt-1 text-xs text-[#DC4545]">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <button type="submit" disabled={submitting} className="dc-btn-primary w-full py-2.5">
                  {submitting ? 'Authenticating...' : 'Sign In'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={registerForm.handleSubmit(onRegisterSubmit)} className="mt-5 space-y-4">
                <div>
                  <label className="dc-label" htmlFor="reg-name">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    autoComplete="name"
                    aria-invalid={Boolean(registerForm.formState.errors.name)}
                    aria-describedby={registerForm.formState.errors.name ? 'reg-name-err' : undefined}
                    className="dc-input"
                    placeholder="Your full name"
                    {...registerForm.register('name')}
                  />
                  {registerForm.formState.errors.name && (
                    <p id="reg-name-err" className="mt-1 text-xs text-[#DC4545]">{registerForm.formState.errors.name.message}</p>
                  )}
                </div>
                <div>
                  <label className="dc-label" htmlFor="reg-email">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    autoComplete="username"
                    spellCheck={false}
                    aria-invalid={Boolean(registerForm.formState.errors.email)}
                    aria-describedby={registerForm.formState.errors.email ? 'reg-email-err' : undefined}
                    className="dc-input"
                    placeholder="citizen@example.com"
                    {...registerForm.register('email')}
                  />
                  {registerForm.formState.errors.email && (
                    <p id="reg-email-err" className="mt-1 text-xs text-[#DC4545]">{registerForm.formState.errors.email.message}</p>
                  )}
                </div>
                <div>
                  <label className="dc-label" htmlFor="reg-dept">
                    Ward / Community Area (Optional)
                  </label>
                  <input
                    id="reg-dept"
                    className="dc-input"
                    placeholder="e.g. Ward 14 Resident"
                    {...registerForm.register('department')}
                  />
                </div>
                <div>
                  <label className="dc-label" htmlFor="reg-password">
                    Password (8+ chars, upper/lower/digit)
                  </label>
                  <div className="relative">
                    <input
                      id="reg-password"
                      type={showRegPass ? 'text' : 'password'}
                      autoComplete="new-password"
                      aria-invalid={Boolean(registerForm.formState.errors.password)}
                      aria-describedby={registerForm.formState.errors.password ? 'reg-pass-err' : undefined}
                      className="dc-input pr-10"
                      {...registerForm.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPass((v) => !v)}
                      aria-pressed={showRegPass}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label={showRegPass ? 'Hide password' : 'Show password'}
                    >
                      {showRegPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {registerForm.formState.errors.password && (
                    <p id="reg-pass-err" className="mt-1 text-xs text-[#DC4545]">{registerForm.formState.errors.password.message}</p>
                  )}
                </div>
                <button type="submit" disabled={submitting} className="dc-btn-primary w-full py-2.5">
                  {submitting ? 'Creating Account...' : 'Create Citizen Account'}
                </button>
              </form>
            )}

            <div className="mt-5 pt-4 border-t border-slate-100 text-center">
              <Link
                to="/citizen-reporting"
                className="text-xs font-medium text-[#3666da] hover:underline"
              >
                Need to submit a public drainage report without signing in? Open Citizen Portal &rarr;
              </Link>
            </div>
          </div>

          {/* Development Demo Role Directory (non-secret email fill helper only) */}
          {demoDirectory.length > 0 && mode === 'login' && (
            <div className="dc-card p-4 bg-white border-amber-200/80">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                  Development Demo Directory
                </span>
                <span className="rounded bg-amber-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                  DEV DEMO MODE
                </span>
              </div>
              <p className="mt-1 text-[11px] text-amber-800">
                Click a role to populate its demo email. Refer to <code className="font-mono">README.md</code> for the configured local development demo password.
              </p>
              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {demoDirectory.map((acct) => (
                  <button
                    key={acct.email}
                    type="button"
                    onClick={() => loginForm.setValue('email', acct.email)}
                    className="flex flex-col items-start rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-left hover:border-[#3666da] transition-colors"
                  >
                    <span className="text-[11px] font-semibold text-[#102A43]">
                      {acct.role.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 truncate w-full">
                      {acct.email}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
