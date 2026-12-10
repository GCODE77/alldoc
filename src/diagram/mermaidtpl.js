// Mermaid 템플릿(28단계, 자체 작성 단순 예시). 글자는 화면 언어를 따른다.
import { t } from '../common/i18n.js';

export function mermaidTemplates() {
  return [
    { id: 'flow', label: t('순서도'), text: [
      'flowchart TD',
      '  A[' + t('시작') + '] --> B{' + t('조건') + '?}',
      '  B -- ' + t('예') + ' --> C[' + t('처리') + ']',
      '  B -- ' + t('아니오') + ' --> D[' + t('다른 처리') + ']',
      '  C --> E[' + t('끝') + ']',
      '  D --> E',
      '',
    ].join('\n') },
    { id: 'seq', label: t('시퀀스'), text: [
      'sequenceDiagram',
      '  participant U as ' + t('사용자'),
      '  participant S as ' + t('서버'),
      '  U->>S: ' + t('요청'),
      '  S-->>U: ' + t('응답'),
      '',
    ].join('\n') },
    { id: 'gantt', label: t('간트'), text: [
      'gantt',
      '  title ' + t('프로젝트 일정'),
      '  dateFormat YYYY-MM-DD',
      '  section ' + t('기획'),
      '  ' + t('요구 분석') + ' :a1, 2026-01-05, 7d',
      '  ' + t('설계') + ' :after a1, 5d',
      '  section ' + t('개발'),
      '  ' + t('구현') + ' :2026-01-20, 14d',
      '',
    ].join('\n') },
    { id: 'class', label: t('클래스'), text: [
      'classDiagram',
      '  class Animal {',
      '    +String name',
      '    +eat()',
      '  }',
      '  class Dog {',
      '    +bark()',
      '  }',
      '  Animal <|-- Dog',
      '',
    ].join('\n') },
  ];
}
