import type { SkillCommand } from './api';

export const BUILTIN_GROUPS = [
  { name: 'Film', nameZh: '影片制作', description: 'Plan the shots and timing before making the film.', descriptionZh: '制作前，先规划每个镜头的画面和时长。' },
  { name: 'Playbook', nameZh: '制作手册', description: 'Save what works in one film and reuse it across a series.', descriptionZh: '从影片中提炼制作方法，让整个系列保持一致。' },
  { name: 'Motion', nameZh: '动效', description: 'Find motions on MotionHub and apply them to a scene.', descriptionZh: '从 MotionHub 挑选动效，应用到指定场景。' },
  { name: 'Voice', nameZh: '配音', description: 'Choose a voice, narrate a film or update changed lines.', descriptionZh: '挑选声音，为影片配音或重配修改过的台词。' },
  { name: 'Media', nameZh: '素材', description: 'Find images, footage and sounds with licensing details.', descriptionZh: '查找图片、视频和声音，了解来源和授权要求。' },
  { name: 'Review', nameZh: '影片审查', description: 'Spot issues before delivery and see where they occur.', descriptionZh: '交付前检查影片，定位问题并获得修改建议。' },
  { name: 'Export', nameZh: '导出', description: 'Verify the latest cut and export a video file.', descriptionZh: '检查最新版本，导出可交付的视频文件。' },
] as const;

type Group = typeof BUILTIN_GROUPS[number]['name'];
function action<T extends string>(group: Group, id: T, name: string, nameZh: string, description: string, descriptionZh: string,
  example: string, exampleZh: string, keywords: string[], requiresPlaybook = false) {
  const groupZh = BUILTIN_GROUPS.find(g => g.name === group)!.nameZh;
  return { id, group, groupZh, name, nameZh, description, descriptionZh, example, exampleZh, keywords: [group, groupZh, ...keywords], requiresPlaybook };
}

export const BUILTIN_COMMANDS = [
  action('Film', 'storyboard', 'Plan a storyboard', '生成分镜',
    'Outline each shot, line and transition without editing the film.', '列出每个镜头的画面、台词和转场，不修改影片。',
    'Plan a 30-second product launch in five shots.', '用五个镜头规划一条 30 秒的新品发布短片。', ['shots', '脚本', '镜头']),
  action('Playbook', 'playbook-create', 'Draft a playbook', '提取制作手册',
    'Turn this film into a reusable draft for you to review and save.', '从当前影片中提炼可复用的规则，生成草稿供你审阅和保存。',
    'Turn this film into a playbook for a weekly series.', '把这部影片做成制作手册，以后每周做一期。', ['extract', '创建', '系列']),
  action('Playbook', 'playbook-update', 'Update a playbook', '更新制作手册',
    'Review proposed changes to this film’s linked playbook before saving.', '需要关联制作手册。先查看修改建议，确认后再保存。',
    'Keep this subtitle style for future episodes.', '把这次调整的字幕样式保存为后续每一期的规则。', ['rule', '修改', '规则'], true),
  action('Playbook', 'playbook-query', 'Consult a playbook', '查询制作手册',
    'Read this film’s linked playbook and earlier films without making changes.', '查阅当前影片关联的制作手册和历史影片，不做修改。',
    'What does the playbook say about fonts and colors?', '这个系列对字体和配色有什么要求？', ['read', 'history', '历史', '规范'], true),
  action('Motion', 'motion-search', 'Find motions', '搜索动效',
    'Search MotionHub online and compare options before importing.', '联网搜索 MotionHub，比较候选动效，不自动导入。',
    'Find a subtle entrance for the opening title.', '找几款适合片头标题的简洁入场动效。', ['animation', '动画']),
  action('Motion', 'motion-use', 'Apply a motion', '应用动效',
    'Import a selected MotionHub motion into a scene and check the result.', '将选定的 MotionHub 动效应用到指定场景并检查效果。',
    'Apply the second motion to the title in scene two.', '把第二款动效用在第二个场景的标题上。', ['apply', '动画', '使用']),
  action('Voice', 'voice-search', 'Find voices', '查找声音',
    'Compare saved and configured voices without generating speech.', '从已保存和已配置的声音中挑选，不生成语音。',
    'Find a calm Mandarin voice for a documentary.', '帮我找一个适合纪录片的沉稳普通话声音。', ['narration', '音色', '旁白']),
  action('Voice', 'voice-generate', 'Generate narration', '生成配音',
    'Narrate the film with a configured voice. Synthesis may cost money.', '用已配置的声音为影片配音。合成语音可能产生费用。',
    'Narrate this film using my selected voice.', '用我选好的声音给这部影片配音。', ['speech', '声音', '旁白']),
  action('Voice', 'voice-update', 'Update narration', '更新配音',
    'Regenerate changed lines and reuse valid recordings. Synthesis may cost money.', '重配改过的台词，保留有效录音。合成语音可能产生费用。',
    'Regenerate only the changed lines in scene three.', '只重配第三个场景里改过的台词。', ['speech', '声音', '旁白', '重配']),
  action('Media', 'media-search', 'Find media', '搜索素材',
    'Search online for images, clips or sounds and check attribution requirements.', '联网查找图片、视频或声音，查看来源和署名要求。',
    'Find footage of a city at night for commercial use.', '找一些可用于商业项目的城市夜景视频。', ['image', 'video', 'sound', '图片', '音效', '声音', '视频']),
  action('Review', 'review', 'Review the film', '全面审片',
    'Check the current cut and suggest fixes by time without changing the film.', '检查当前影片，按时间列出问题和建议，不自动修改。',
    'Review this cut for legibility, pacing and technical issues.', '检查这版影片的文字可读性、节奏和技术问题。', ['check', '检查', '审查']),
  action('Export', 'export', 'Export the film', '导出影片',
    'Verify the current film and export an MP4 into the project folder.', '验证当前影片，将 MP4 导出到项目文件夹。',
    'Export the latest cut as an MP4.', '把最新版本导出为 MP4 视频。', ['delivery', '视频', '交付']),
] satisfies SkillCommand[];

export type BuiltinCommand = typeof BUILTIN_COMMANDS[number];
export type BuiltinId = BuiltinCommand['id'];
export function isBuiltinId(value: unknown): value is BuiltinId {
  return BUILTIN_COMMANDS.some(c => c.id === value);
}
