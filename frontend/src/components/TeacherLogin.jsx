import { SignIn } from './SignIn';

// Login happens at the portal for every role (see SignIn.jsx); this route only sets where an admin lands.
export function TeacherLogin() {
  return <SignIn area="teacher" />;
}

export default TeacherLogin;
