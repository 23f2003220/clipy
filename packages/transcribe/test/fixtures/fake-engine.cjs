const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = {
  OfflineRecognizer: {
    async createAsync() {
      const mode = readFileSync(join(__dirname, 'mode.txt'), 'utf8');
      appendFileSync(join(__dirname, 'starts.txt'), 'start\n');
      if (mode === 'load-exit') process.exit(1);
      if (mode === 'load-throw') throw new Error('fake model load failure');
      let decodes = 0;
      return {
        createStream() {
          return { acceptWaveform() {} };
        },
        async decodeAsync() {
          decodes++;
          appendFileSync(join(__dirname, 'decodes.txt'), 'decode\n');
          if (mode === 'always-exit') process.exit(1);
          const marker = join(__dirname, 'crashed');
          if (mode === 'once' && decodes === 2 && !existsSync(marker)) {
            writeFileSync(marker, '');
            process.exit(1);
          }
          return { text: 'fake speech', tokens: [], timestamps: [] };
        },
      };
    },
  },
};
