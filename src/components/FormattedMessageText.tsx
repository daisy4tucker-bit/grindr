import React from 'react';

interface FormattedMessageTextProps {
  text?: string | null;
  className?: string;
}

function renderInlineBold(line: string, keyPrefix: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-extrabold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
  });
}

export const FormattedMessageText: React.FC<FormattedMessageTextProps> = ({
  text,
  className = '',
}) => {
  if (!text) return null;

  const lines = text.split('\n');

  return (
    <div className={`whitespace-pre-line break-words ${className}`.trim()}>
      {lines.map((line, idx) => {
        const headingMatch = /^#{1,3}\s+(.+)$/.exec(line.trim());
        if (headingMatch) {
          return (
            <div key={idx} className="font-extrabold tracking-tight mt-1.5 mb-0.5">
              {renderInlineBold(headingMatch[1], `h-${idx}`)}
            </div>
          );
        }

        if (line === '') {
          return <div key={idx} className="h-2" />;
        }

        return (
          <div key={idx}>
            {renderInlineBold(line, `l-${idx}`)}
          </div>
        );
      })}
    </div>
  );
};
