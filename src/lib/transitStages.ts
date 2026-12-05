import type { TransitStatus } from '@/types';

export const TRANSIT_STAGES = [
  { step: 1, status: 'approved', key: 'admin.approved', label: 'Approved', progress: 25 },
  { step: 2, status: 'en_route_pickup', key: 'portal.stage1', label: 'On the way to pick up', progress: 40 },
  { step: 3, status: 'picked_up', key: 'portal.stage2', label: 'Picked up', progress: 60 },
  { step: 4, status: 'en_route_hospital', key: 'portal.stage3', label: 'On the way to destination', progress: 80 },
  { step: 5, status: 'dropped_off', key: 'portal.stage4', label: 'Arrived', progress: 100 },
] as const;

export function getTransitStageIndex(status: TransitStatus) {
  return TRANSIT_STAGES.findIndex(stage => stage.status === (status === 'en_route_next' ? 'dropped_off' : status));
}
