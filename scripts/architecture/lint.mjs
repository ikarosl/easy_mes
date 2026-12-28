import { ESLint } from 'eslint';
import { apiFiles, architectureConfig } from '../../eslint.config.mjs';

export async function lintFindings() {
  const findings = [];
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: architectureConfig((item) => findings.push(item)),
  });
  const results = await eslint.lintFiles([apiFiles]);
  for (const result of results) {
    for (const message of result.messages) {
      if (message.fatal || (!message.ruleId && message.severity === 2))
        throw new Error(`${result.filePath}:${message.line} ${message.message}`);
    }
  }
  return findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}
