import { describeAudio } from '../utils/mood';
self.onmessage = ({ data }) => self.postMessage(describeAudio(data.samples, data.rate));
