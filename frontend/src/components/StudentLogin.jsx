import { SignIn } from './SignIn';

// Login happens at the portal for every role (see SignIn.jsx); this route only sets where an admin lands.
export function StudentLogin() {
  return <SignIn area="student" />;
}

export default StudentLogin;
