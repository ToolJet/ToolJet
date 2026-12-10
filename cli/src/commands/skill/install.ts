import { Command, Flags } from '@oclif/core';
import * as path from 'path';

import { Project } from '../../lib/app/project';
import { claudeSkillsDir, IMPORT_SKILL, installImportSkill, installSkill } from '../../lib/app/skill';
import { formatError, formatSuccess } from '../../lib/log';

export default class SkillInstall extends Command {
  static description =
    'Write the instructions for building this app in Code mode for coding agents: CLAUDE.md (Claude Code), AGENTS.md (Codex, Windsurf) and .cursor/rules/tooljet.mdc (Cursor), from one source. With --import, install the skill that migrates an existing React app into a ToolJet app instead (Claude Code, from any folder).';

  static examples = [
    '$ tooljet skill install',
    '$ tooljet skill install --import   # then ask Claude Code to import a React app into ToolJet',
  ];

  static flags = {
    import: Flags.boolean({
      description: `Install the ${IMPORT_SKILL} skill into Claude Code's skills folder (~/.claude/skills); needs no app project`,
      default: false,
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(SkillInstall);
    try {
      if (flags.import) {
        const dir = claudeSkillsDir();
        for (const write of installImportSkill(dir))
          this.log(formatSuccess(`${path.join(dir, write.file)}: ${write.status}`));
        this.log('\nStart a new Claude Code session, then ask it to import your React app into ToolJet.\n');
        return;
      }
      const project = Project.find();
      for (const write of installSkill(project.root)) this.log(formatSuccess(`${write.file}: ${write.status}`));
    } catch (err) {
      this.log(formatError((err as Error).message));
      process.exit(1);
    }
  }
}
