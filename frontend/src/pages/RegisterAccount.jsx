import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  Lock,
  Mail,
  User,
  KeyRound,
  ArrowRight,
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Building2,
  CheckCircle2,
  Factory,
  Truck,
  Store,
  RefreshCw,
  Info,
} from 'lucide-react';

export default function RegisterAccount() {
  const [accountType, setAccountType] = useState('enterprise'); // 'enterprise' | 'consumer'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const { register } = useAuth();
  const navigate = useNavigate();

  // Password strength helper
  const getPasswordStrength = (pwd) => {
    if (!pwd) return { score: 0, label: '', color: '#e2e8f0', width: '0%' };
    let score = 0;
    if (pwd.length >= 6) score += 1;
    if (pwd.length >= 8) score += 1;
    if (/[0-9]/.test(pwd) && /[a-zA-Z]/.test(pwd)) score += 1;
    if (/[^a-zA-Z0-9]/.test(pwd)) score += 1;

    if (score <= 1) return { score: 1, label: 'Weak (min 6 chars)', color: '#ef4444', width: '25%' };
    if (score === 2) return { score: 2, label: 'Fair (add numbers & symbols)', color: '#f59e0b', width: '50%' };
    if (score === 3) return { score: 3, label: 'Good', color: '#10b981', width: '75%' };
    return { score: 4, label: 'Strong', color: '#059669', width: '100%' };
  };

  const strength = getPasswordStrength(password);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !email.trim() || !password) {
      setError('Please fill in all required fields.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please verify your confirmation password.');
      return;
    }

    if (accountType === 'enterprise' && !accessCode.trim()) {
      setError('Please enter your Organization Access Code, or switch to Individual Consumer.');
      return;
    }

    try {
      setLoading(true);

      const payload = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        confirmPassword,
      };

      if (accountType === 'enterprise') {
        payload.accessCode = accessCode.trim().toUpperCase();
      }

      await register(payload);

      // Redirect directly to login with prefilled email and success alert (no passwords in URL)
      const cleanEmail = email.trim().toLowerCase();
      navigate(`/login?registered=true&email=${encodeURIComponent(cleanEmail)}`, { replace: true });
    } catch (err) {
      console.error('Registration error:', err);
      setError(err.message || 'Registration failed. Please check your credentials or organization code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="register-split-wrapper">
      {/* Return link */}
      <div style={{ maxWidth: '1040px', width: '100%', marginBottom: '14px' }}>
        <Link to="/" className="back-to-home-link">
          <ArrowLeft size={14} />
          <span>Back to Overview</span>
        </Link>
      </div>

      <div className="register-split-card">
        {/* Left Side: Brand, Architecture & Role Overview */}
        <div className="register-brand-panel">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
              <div style={{ padding: '8px', borderRadius: '10px', background: 'rgba(30, 64, 175, 0.4)', display: 'inline-flex' }}>
                <ShieldCheck size={24} color="#60a5fa" />
              </div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>
                TraceChain
              </h2>
            </div>
            <p className="brand-tagline">
              Permissioned Supply Chain Provenance Consortium backed by Hyperledger Fabric 2.5 LTS.
            </p>

            {/* Consortium Roles Showcase */}
            <div className="role-showcase-list">
              <div className="role-showcase-item">
                <div className="role-showcase-icon">
                  <Factory size={16} color="#93c5fd" />
                </div>
                <div>
                  <div className="role-showcase-title">
                    <span>Manufacturer</span>
                    <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(255,255,255,0.1)', color: '#cbd5e1' }}>Org1MSP</span>
                  </div>
                  <div className="role-showcase-desc">
                    Product genesis registration, canonical hash computation &amp; ECDSA P-256 origin signing.
                  </div>
                </div>
              </div>

              <div className="role-showcase-item">
                <div className="role-showcase-icon">
                  <Truck size={16} color="#93c5fd" />
                </div>
                <div>
                  <div className="role-showcase-title">
                    <span>Distributor</span>
                    <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(255,255,255,0.1)', color: '#cbd5e1' }}>Org2MSP</span>
                  </div>
                  <div className="role-showcase-desc">
                    Inbound consignment receipt, physical transit checks &amp; multi-hop custody transfer.
                  </div>
                </div>
              </div>

              <div className="role-showcase-item">
                <div className="role-showcase-icon">
                  <Store size={16} color="#93c5fd" />
                </div>
                <div>
                  <div className="role-showcase-title">
                    <span>Retailer</span>
                    <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(255,255,255,0.1)', color: '#cbd5e1' }}>Org2MSP</span>
                  </div>
                  <div className="role-showcase-desc">
                    Store inventory intake &amp; point-of-sale customer sales commit with terminal lock.
                  </div>
                </div>
              </div>

              <div className="role-showcase-item">
                <div className="role-showcase-icon">
                  <User size={16} color="#a7f3d0" />
                </div>
                <div>
                  <div className="role-showcase-title">
                    <span>Consumer</span>
                    <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(16,185,129,0.2)', color: '#6ee7b7' }}>Public / Individual</span>
                  </div>
                  <div className="role-showcase-desc">
                    Product authenticity verification, QR scanning, warranty audit &amp; Trust Index score.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div>
            {/* Cryptographic Badges */}
            <div className="register-trust-pills">
              <span className="register-trust-pill">Hyperledger Fabric 2.5</span>
              <span className="register-trust-pill">SHA-256 Hashing</span>
              <span className="register-trust-pill">ECDSA P-256 Signatures</span>
              <span className="register-trust-pill">Raft CFT Consensus</span>
            </div>

            {/* Guest Public Verify Callout */}
            <div className="register-guest-box">
              <div style={{ fontWeight: 600, marginBottom: '2px', color: '#ffffff' }}>
                Verifying a physical product?
              </div>
              <div>
                End consumers do not need an account to audit product authenticity or inspect blockchain history.
              </div>
              <Link to="/verify">
                <span>Verify Product or Scan QR</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>

        {/* Right Side: Registration Form with Account Category Selector */}
        <div className="register-form-panel">
          <div style={{ marginBottom: '18px' }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-main)', margin: '0 0 6px 0' }}>
              Create Your Account
            </h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: 0 }}>
              Join the TraceChain supply chain provenance network
            </p>
          </div>

          {/* Account Category Selector */}
          <div className="account-type-toggle" role="group" aria-label="Select account type">
            <button
              type="button"
              className={`account-type-btn ${accountType === 'enterprise' ? 'active' : ''}`}
              onClick={() => {
                setAccountType('enterprise');
                setError(null);
              }}
              disabled={loading}
            >
              <div className="type-btn-header">
                <Building2 size={16} />
                <span>Enterprise Partner</span>
              </div>
              <div className="type-btn-desc">
                Manufacturer, Logistics, or Retail personnel with an authorized access code
              </div>
            </button>

            <button
              type="button"
              className={`account-type-btn ${accountType === 'consumer' ? 'active' : ''}`}
              onClick={() => {
                setAccountType('consumer');
                setAccessCode('');
                setError(null);
              }}
              disabled={loading}
            >
              <div className="type-btn-header">
                <User size={16} />
                <span>Individual Consumer</span>
              </div>
              <div className="type-btn-desc">
                Personal account for product tracking &amp; ownership warranty history
              </div>
            </button>
          </div>

          {/* Category Contextual Notice */}
          {accountType === 'enterprise' ? (
            <div className="account-type-hint-box hint-enterprise">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <Info size={15} color="#1e40af" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  <strong>Enterprise Onboarding:</strong> Requires an authorized Organization Access Code from your company administrator. Role permissions are validated server-side.
                </span>
              </div>
            </div>
          ) : (
            <div className="account-type-hint-box hint-consumer">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                <CheckCircle2 size={15} color="#059669" style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  <strong>Consumer Registration:</strong> Simple, fast signup. No organization code required. Track verified products in your personal dashboard.
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="alert alert-error" style={{ marginBottom: '16px' }}>
              <AlertCircle size={16} />
              <div className="alert-content" style={{ fontSize: '0.86rem' }}>{error}</div>
            </div>
          )}

          {/* Registration Form */}
          <form onSubmit={handleSubmit} className="login-form">
            {/* Full Name */}
            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" htmlFor="register-name">
                <User size={13} color="var(--text-muted)" />
                <span>Full Name</span>
              </label>
              <input
                id="register-name"
                type="text"
                className="form-control"
                placeholder="e.g. Alex Morgan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={loading}
                autoComplete="name"
              />
            </div>

            {/* Email Address */}
            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" htmlFor="register-email">
                <Mail size={13} color="var(--text-muted)" />
                <span>{accountType === 'enterprise' ? 'Work Email Address' : 'Email Address'}</span>
              </label>
              <input
                id="register-email"
                type="email"
                className="form-control"
                placeholder={accountType === 'enterprise' ? 'name@organization.com' : 'name@example.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
                autoComplete="email"
              />
            </div>

            {/* Password */}
            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" htmlFor="register-password">
                <Lock size={13} color="var(--text-muted)" />
                <span>Password</span>
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-control"
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  style={{ paddingRight: '38px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              {/* Real-time Password Strength Meter */}
              {password.length > 0 && (
                <div className="password-meter-wrap">
                  <div className="password-meter-bar">
                    <div
                      className="password-meter-fill"
                      style={{
                        width: strength.width,
                        backgroundColor: strength.color,
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '0.72rem', color: strength.color, fontWeight: 600 }}>
                    {strength.label}
                  </span>
                </div>
              )}
            </div>

            {/* Confirm Password */}
            <div className="form-group" style={{ marginBottom: '16px' }}>
              <label className="form-label" htmlFor="register-confirm-password">
                <Lock size={13} color="var(--text-muted)" />
                <span>Confirm Password</span>
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  className="form-control"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  disabled={loading}
                  autoComplete="new-password"
                  style={{ paddingRight: '38px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              {/* Password Matching Feedback */}
              {passwordsMatch && (
                <div className="password-match-badge" style={{ color: 'var(--success)' }}>
                  <CheckCircle2 size={13} />
                  <span>Passwords match</span>
                </div>
              )}
              {passwordsMismatch && (
                <div className="password-match-badge" style={{ color: 'var(--danger)' }}>
                  <AlertCircle size={13} />
                  <span>Passwords do not match</span>
                </div>
              )}
            </div>

            {/* Organization Access Code (Visible ONLY for Enterprise Partner) */}
            {accountType === 'enterprise' && (
              <div className="form-group" style={{ marginBottom: '18px' }}>
                <label className="form-label" htmlFor="access-code-input">
                  <KeyRound size={13} color="var(--primary)" />
                  <span>Organization Access Code</span>
                </label>
                <input
                  id="access-code-input"
                  type="text"
                  className="form-control access-code-input"
                  placeholder="e.g. ORG-ACCESS-CODE"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                  required={accountType === 'enterprise'}
                  disabled={loading}
                  autoComplete="off"
                  spellCheck="false"
                />
                <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  Provided by your organization administrator. Role and blockchain consortium MSP are verified server-side.
                </span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={loading}
              style={{ height: '44px', fontSize: '0.92rem', marginTop: '6px' }}
            >
              {loading ? (
                <>
                  <RefreshCw size={15} className="spin" style={{ marginRight: '6px' }} />
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <span>{accountType === 'enterprise' ? 'Create Enterprise Account' : 'Create Consumer Account'}</span>
                  <ArrowRight size={15} style={{ marginLeft: '6px' }} />
                </>
              )}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: '18px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Already have an account?{' '}
            <Link to="/login" style={{ color: 'var(--primary)', fontWeight: 600 }}>
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
