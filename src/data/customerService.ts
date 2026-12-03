import { Profile } from '../types';

export const CUSTOMER_SERVICE_PROFILE_ID = 'customer-service';

export const CUSTOMER_SERVICE_PROFILE: Profile = {
  id: CUSTOMER_SERVICE_PROFILE_ID,
  name: 'Customer Service',
  age: 24,
  distance: 'Live Support · 24/7',
  distanceMeters: 0,
  isOnline: true,
  availabilityStatus: 'available',
  isIdVerified: true,
  isPhotoVerified: true,
  isVip: true,
  lastActive: 'Online now',
  image: '',
  album: [],
  headline: '24/7 Membership & Billing Support',
  bio: 'Real-time customer service connected directly to live operators and Telegram.',
  lookingFor: ['Membership Activation', 'Billing & Account Support'],
  tribes: [],
  height: '',
  weight: '',
  bodyType: '',
  relationshipStatus: '',
  position: '',
  ethnicity: '',
  locationCity: '24/7 Live Support Desk',
  health: {
    testedDate: '',
    prep: false,
    covidVaccinated: false,
  },
  social: {},
};
