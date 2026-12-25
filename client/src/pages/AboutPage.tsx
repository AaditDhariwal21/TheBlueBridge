import { MEMBERSHIP_PATH } from '../app/site';
import { AboutStory } from '../components/sections/AboutStory';
import { ClosingCall } from '../components/sections/ClosingCall';
import { VisionMission } from '../components/sections/VisionMission';

export function AboutPage() {
  return (
    <>
      <AboutStory />
      <VisionMission />
      <ClosingCall
        title="Is Jodhpur part of your story too?"
        to={MEMBERSHIP_PATH}
        action="Explore Membership"
      >
        <p>See who can join The Blue Bridge, and how an application works.</p>
      </ClosingCall>
    </>
  );
}
