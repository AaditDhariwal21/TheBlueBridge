import { ClosingCall } from '../components/sections/ClosingCall';
import { Eligibility } from '../components/sections/Eligibility';
import { JoiningSteps } from '../components/sections/JoiningSteps';
import { PageIntro } from '../components/sections/PageIntro';
import { useAuth } from '../features/auth/authContext';
import { AUTH_PATHS } from '../features/auth/paths';

/** /membership: who can join, what is asked of members, how to apply, and the way to sign-up. */
export function MembershipPage() {
  const { state } = useAuth();
  return (
    <>
      <PageIntro eyebrow="Membership" title="Membership is by invitation">
        <p>
          The Blue Bridge grows through its members. To apply, you need a connection to Jodhpur and
          a referral code from an existing member.
        </p>
      </PageIntro>
      <Eligibility />
      <JoiningSteps />
      {state.status === 'signedIn' ? (
        <ClosingCall
          title="You already have an account"
          to={AUTH_PATHS.account}
          action="Go to your account"
        >
          <p>
            {state.me.status === 'approved'
              ? 'Know someone who belongs here? Your account page has the referral code she will need to apply.'
              : 'Your account page shows where your application stands.'}
          </p>
        </ClosingCall>
      ) : (
        <ClosingCall
          title="Have a referral code?"
          to={AUTH_PATHS.signUp}
          action="Create your account"
        >
          <p>
            You need a referral code from an existing member to apply. If you do not have one, ask a
            member you know.
          </p>
        </ClosingCall>
      )}
    </>
  );
}
