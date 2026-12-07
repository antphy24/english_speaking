import { SignIn } from './SignIn';

// One shared HreF login for every role (see SignIn.jsx); this route only sets the wording.
export function TeacherLogin() {
  return <SignIn area="teacher" />;
}

export default TeacherLogin;
