import { SignIn } from './SignIn';

// One shared HreF login for every role (see SignIn.jsx); this route only sets the wording.
export function StudentLogin() {
  return <SignIn area="student" />;
}

export default StudentLogin;
