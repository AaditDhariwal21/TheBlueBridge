import { MEMBERSHIP_PATH } from '../app/site';
import { Belonging } from '../components/sections/Belonging';
import { ClosingCall } from '../components/sections/ClosingCall';
import { Hero } from '../components/sections/Hero';
import { Pillars } from '../components/sections/Pillars';
import { Purpose } from '../components/sections/Purpose';
import { Segments } from '../components/sections/Segments';

export function HomePage() {
  return (
    <>
      <Hero />
      <Purpose />
      <Pillars />
      <Segments />
      <Belonging />
      <ClosingCall
        title={
          <>
            <span className="block">Some connections are worth making. </span>
            <span className="block">Some communities are worth building.</span>
          </>
        }
        to={MEMBERSHIP_PATH}
        action="Explore Membership"
      >
        <p>
          If Jodhpur is part of your story and meaningful professional relationships matter to you,
          The Blue Bridge may be the community you’ve been looking for.
        </p>
        <p>
          Come with your experience, your ideas, your questions and your ambitions. There is room
          for all of them here.
        </p>
      </ClosingCall>
    </>
  );
}
