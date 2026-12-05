import { collectProfile, formatProfile } from '../system/profile.js';

const profile = collectProfile();
console.log(JSON.stringify(profile, null, 2));
console.log('');
console.log(formatProfile(profile));
