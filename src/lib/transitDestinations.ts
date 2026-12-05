export interface GeocodeItem {
  id: string;
  name: string;
  display_name: string;
  lat: number;
  lon: number;
  country_code: string;
  state: string;
  is_verified_hospital: boolean;
}

// Curated verified Malaysian public & specialist hospitals registry with verified coordinates
export const CURATED_MALAYSIAN_DESTINATIONS: GeocodeItem[] = [
  {
    id: 'my-hosp-htj',
    name: "Hospital Tuanku Ja'afar (HTJ)",
    display_name: "Hospital Tuanku Ja'afar, Jalan Rasah, 70300 Seremban, Negeri Sembilan, Malaysia",
    lat: 2.7167,
    lon: 101.9422,
    country_code: 'my',
    state: 'Negeri Sembilan',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-hkl',
    name: 'Hospital Kuala Lumpur (HKL)',
    display_name: 'Hospital Kuala Lumpur, Jalan Pahang, 50586 Kuala Lumpur, Malaysia',
    lat: 3.1718,
    lon: 101.7019,
    country_code: 'my',
    state: 'Kuala Lumpur',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-ppum',
    name: 'University Malaya Medical Centre (PPUM)',
    display_name: 'Pusat Perubatan Universiti Malaya, Lembah Pantai, 59100 Kuala Lumpur, Malaysia',
    lat: 3.1132,
    lon: 101.6534,
    country_code: 'my',
    state: 'Kuala Lumpur',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-selayang',
    name: 'Hospital Selayang',
    display_name: 'Hospital Selayang, Lebuhraya Selayang-Kepong, 68100 Batu Caves, Selangor, Malaysia',
    lat: 3.2458,
    lon: 101.6508,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-serdang',
    name: 'Hospital Sultan Idris Shah (Serdang)',
    display_name: 'Hospital Sultan Idris Shah, Jalan Puchong, 43000 Kajang, Selangor, Malaysia',
    lat: 2.9765,
    lon: 101.7214,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-ijn',
    name: 'Institut Jantung Negara (National Heart Institute)',
    display_name: 'Institut Jantung Negara, 145 Jalan Tun Razak, 50400 Kuala Lumpur, Malaysia',
    lat: 3.1706,
    lon: 101.7118,
    country_code: 'my',
    state: 'Kuala Lumpur',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-htar',
    name: 'Hospital Tengku Ampuan Rahimah (HTAR Klang)',
    display_name: 'Hospital Tengku Ampuan Rahimah, Jalan Langat, 41200 Klang, Selangor, Malaysia',
    lat: 3.0205,
    lon: 101.4402,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-sgbuloh',
    name: 'Hospital Sungai Buloh',
    display_name: 'Hospital Sungai Buloh, Jalan Hospital, 47000 Sungai Buloh, Selangor, Malaysia',
    lat: 3.2185,
    lon: 101.5818,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-shahalam',
    name: 'Hospital Shah Alam',
    display_name: 'Hospital Shah Alam, Seksyen 7, 40000 Shah Alam, Selangor, Malaysia',
    lat: 3.0715,
    lon: 101.4908,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-putrajaya',
    name: 'Hospital Putrajaya',
    display_name: 'Hospital Putrajaya, Pusat Pentadbiran Kerajaan Persekutuan, Presint 7, 62250 Putrajaya, Malaysia',
    lat: 2.9288,
    lon: 101.6742,
    country_code: 'my',
    state: 'Putrajaya',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-sunway',
    name: 'Sunway Medical Centre',
    display_name: 'Sunway Medical Centre, 5 Jalan Lagoon Selatan, 47500 Petaling Jaya, Selangor, Malaysia',
    lat: 3.0674,
    lon: 101.6095,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
  {
    id: 'my-hosp-sjmc',
    name: 'Subang Jaya Medical Centre (SJMC)',
    display_name: 'Subang Jaya Medical Centre, 1 Jalan SS 12/1A, 47500 Subang Jaya, Selangor, Malaysia',
    lat: 3.0772,
    lon: 101.5934,
    country_code: 'my',
    state: 'Selangor',
    is_verified_hospital: true,
  },
];
