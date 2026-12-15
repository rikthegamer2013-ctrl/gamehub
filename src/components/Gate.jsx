import AuthForm from './AuthForm.jsx';

// Shows children only for logged-in users, otherwise a login box.
export default function Gate({ user, onUser, what, children }) {
  if (user) return children;
  return (
    <div className="gate">
      <h2>🔒 Log in to use {what}</h2>
      <p className="muted">It's free and takes ten seconds. Just a username and password.</p>
      <AuthForm onUser={onUser} />
    </div>
  );
}
