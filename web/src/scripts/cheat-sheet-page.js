/**
 * Hides the cheat sheet while an exam-mode test is in progress on this device.
 */
import { byId } from '../lib/dom.js';
import { isExamInProgress } from '../lib/storage.js';

if (isExamInProgress()) {
  byId('cheat-content').hidden = true;
  byId('cheat-blocked').hidden = false;
}
