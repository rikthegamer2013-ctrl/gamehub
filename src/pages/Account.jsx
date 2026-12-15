import { useState } from 'react';
import { api } from '../api.js';
import AuthForm from '../components/AuthForm.jsx';

export default function Account({ user, onUser }) {
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  if (!user) {
    return (
      <div className="gate">
        <h2>Welcome 👋</h2>
        <p className="muted">Log in or create an account. Just a username and password.</p>
        <AuthForm onUser={onUser} />
      </div>
    );
  }

  const change = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      await api.changePassword(oldPw, newPw);
      setMsg('Password changed. Other devices were signed out.');
      setOldPw('');
      setNewPw('');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="gate">
      <h2>👤 {user.name}</h2>
      <form className="card auth" onSubmit={change}>
        <b>Change password</b>
        <label>Current password<input type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoComplete="current-password" required /></label>
        <label>New password<input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} minLength={8} autoComplete="new-password" required /></label>
        {msg && <p className="ok">{msg}</p>}
        {error && <p className="error">{error}</p>}
        <button className="btn primary">Change password</button>
      </form>
      <button
        className="btn"
        onClick={async () => {
          await api.logout();
          onUser(null);
        }}
      >
        Log out
      </button>
    </div>
  );
}
