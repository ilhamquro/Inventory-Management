import React from 'react';
import {
  Bike,
  Briefcase,
  Building2,
  DoorOpen,
  Server,
  Trees,
  Users,
  Warehouse,
} from 'lucide-react';
import type { LocationIconKey } from '../shared/types';
import { inferLocationIconKey } from '../shared/inventoryRules';

interface LocationIconProps {
  iconKey?: LocationIconKey | string;
  locationName?: string;
  className?: string;
}

export function LocationIcon({ iconKey, locationName = '', className = 'w-5 h-5' }: LocationIconProps) {
  const validKeys: LocationIconKey[] = [
    'building',
    'office',
    'meeting',
    'parking',
    'park',
    'warehouse',
    'server',
    'room',
  ];

  const resolvedKey: LocationIconKey =
    iconKey && validKeys.includes(iconKey as LocationIconKey)
      ? (iconKey as LocationIconKey)
      : inferLocationIconKey(locationName);

  switch (resolvedKey) {
    case 'parking':
      return <Bike className={className} />;
    case 'park':
      return <Trees className={className} />;
    case 'meeting':
      return <Users className={className} />;
    case 'office':
      return <Briefcase className={className} />;
    case 'warehouse':
      return <Warehouse className={className} />;
    case 'server':
      return <Server className={className} />;
    case 'room':
      return <DoorOpen className={className} />;
    case 'building':
    default:
      return <Building2 className={className} />;
  }
}

export const LOCATION_ICON_OPTIONS: { key: LocationIconKey; label: string }[] = [
  { key: 'building', label: 'Gedung / Area Utama' },
  { key: 'office', label: 'Kantor / Ruang Kerja' },
  { key: 'meeting', label: 'Ruang Meeting / Kelas' },
  { key: 'parking', label: 'Parkiran / Kendaraan (Motor)' },
  { key: 'park', label: 'Taman / Outdoor' },
  { key: 'warehouse', label: 'Gudang / Logistik' },
  { key: 'server', label: 'Ruang Server / Lab IT' },
  { key: 'room', label: 'Ruangan Lainnya' },
];
