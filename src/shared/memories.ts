// Team profile, event pass and post-game memories: shared by the Worker (API) and the browser (cards, ZIP, LinkedIn text).

export const PROGRAMME = 'NEXUS 2026';
export const ORGANISER = 'Hexaware Technologies';
export const MAX_MEMBERS = 6; // the representative + up to 5 teammates

/** What the registered team sees about itself (the pass is drawn from this). */
export interface TeamProfile {
  teamId: string;
  teamNo: number | null;
  name: string;
  leadName: string | null;
  members: string[];        // everyone else in the team
  college: string | null;
  selfieUrl: string | null;
  memoryKey: string | null;
  recoveryPin?: string | null; // only in the logged-in team's own profile, never in memories
  event: { code: string; name: string; date: string; phase: string };
}

export interface MemorySpin {
  roundNo: 1 | 2;
  seq: number;
  title: string;
  sceneId: string | null;   // round 1: the original scene
  sceneUrl: string | null;  // round 1: the original scene's image
  concepts: string[];       // round 2: genre, hero, setting
  imageUrl: string;         // the team's uploaded image
  prompt: string | null;
  score: number | null;
  criteria: Record<string, number> | null;
  feedback: string | null;
  hostScored: boolean;
  status: string;
}

export interface MemoriesResponse {
  ready: boolean;           // true once the final standings are shown
  team: TeamProfile;
  rank: number | null;
  teamCount: number;
  total: number;
  bonus: number;
  spins: MemorySpin[];
}

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/** Everyone in the team, representative first. */
export function teamMembers(t: Pick<TeamProfile, 'leadName' | 'members'>) {
  return [t.leadName, ...t.members].filter((x): x is string => !!x && !!x.trim());
}

function judgedBy(spins: MemorySpin[]) {
  const host = spins.filter((s) => s.hostScored).length;
  if (!spins.length || host === 0) return 'Every image was judged blind by an AI judge.';
  return host === spins.length ? 'Every image was scored live by the host.' : 'Our images were scored by an AI judge and the host.';
}

function experienceParagraph(m: MemoriesResponse) {
  const t = m.team;
  const spins = m.spins.filter((s) => s.score !== null);
  const best = spins.reduce<MemorySpin | null>((a, s) => (!a || (s.score ?? 0) > (a.score ?? 0) ? s : a), null);
  const place = m.rank
    ? m.rank === 1 ? `and we finished 1st out of ${m.teamCount} teams 🏆` : `and we finished ${ordinal(m.rank)} out of ${m.teamCount} teams`
    : `alongside ${m.teamCount} teams`;
  const bestLine = best
    ? ` Our proudest moment: ${best.roundNo === 1 ? `recreating "${best.title}"` : `our "${best.concepts.join(' + ')}" poster`}, which scored ${Math.round(best.score!)}/100.`
    : '';
  return `In ${t.event.name}, our team "${t.name}"${t.teamNo ? ` (Team ${t.teamNo})` : ''} raced the clock with generative AI: we memorised movie scenes for a few seconds and recreated them from memory, then spun the reels and designed posters for movie mashups nobody had ever imagined. ${judgedBy(spins)} We scored ${Math.round(m.total)} points ${place}.${bestLine} It taught us how much precise prompting, quick thinking and teamwork matter when you turn ideas into pixels.`;
}

/** The standard NEXUS 2026 post, personalised with the event, team, position and a line on the experience. */
export function linkedInPost(m: MemoriesResponse) {
  return `✨ Not onboarded yet, but already experiencing the journey!

They say a great career begins with a great opportunity. Sometimes, it begins with an unforgettable experience.

Participating in ${m.team.event.name} as part of NEXUS 2026 by Hexaware Technologies was one such experience for me.

${experienceParagraph(m)}

What started as an exciting event turned into a wonderful opportunity to challenge myself, think differently, collaborate with others, and build connections with people who could be part of my future professional journey.

As an aspiring professional preparing to transition from campus to corporate, initiatives like these remind me that professional growth is not limited to technical knowledge. It is equally about creativity, confidence, adaptability, teamwork, and the willingness to learn.

Experiencing this environment even before my official onboarding makes me all the more excited about the journey ahead with Hexaware.

A huge thank you to everyone who made this experience possible and for investing in the growth and engagement of future talent.

@Vinod Chandran
@Satyendu Mohanty
@Krishna Balagurunathan
@ShyamalaLakshmi I
@Babu Duraiswamy
@Chellameena A
@Sudha G
@Annsen V
@Gokulakrishnan K
@Kirit Balasubramaniam
@Venkatesan Ramadass
@Nishanth S

@Hexaware Technologies
@Mavericks 360 from Hexaware
@Venkatesh Ragipati

Here's to new connections, fresh perspectives, exciting challenges, and endless possibilities! 🚀

Before the first day. Beyond the classroom. Towards a brighter future.

#NEXUS2026 #Hexaware #HexawareTechnologies #Mavericks360 #FutureHexawarian #CampusToCorporate #PreOnboardingExperience #FutureOfWork #YoungProfessionals #Creativity #Collaboration #LearningJourney #NewBeginnings`;
}
