import type { MobilityType } from '@/types';

export const disabilityLabels: Record<MobilityType, string> = {
  'Motorized Wheelchair': 'profile.mobilityMotorizedWheelchair',
  'Manual Wheelchair': 'profile.mobilityManualWheelchair',
  'Assisted Walk': 'profile.mobilityAssistedWalk',
  None: 'profile.mobilityNone',
  'None / Escort': 'profile.mobilityNoneEscort',
  Blind: 'profile.disabilityBlind',
  'Deaf and Mute': 'profile.disabilityDeafMute',
  Autistic: 'profile.disabilityAutistic',
  'Learning Disability': 'profile.disabilityLearning',
};

export const disabilityOptions = Object.keys(disabilityLabels) as MobilityType[];
