import React from 'react';
import {
  X,
  Heart,
  Shield,
  Users,
  Briefcase,
  FileText,
  Lock,
  Mail,
  TrendingUp,
  Scale,
} from 'lucide-react';
import { GrindrLogo } from './GrindrLogo';

export type InfoModalType =
  | 'about'
  | 'equality'
  | 'careers'
  | 'advertise'
  | 'help'
  | 'blog'
  | 'terms'
  | 'privacy'
  | 'guidelines'
  | 'contact'
  | 'investors';

interface InfoModalProps {
  type: InfoModalType;
  onClose: () => void;
}

export const InfoModal: React.FC<InfoModalProps> = ({ type, onClose }) => {
  const contentMap: Record<
    InfoModalType,
    {
      title: string;
      subtitle: string;
      badge: string;
      icon: React.ReactNode;
      body: React.ReactNode;
    }
  > = {
    about: {
      title: 'About Grindr',
      subtitle: 'Connecting the global LGBTQ+ community since 2009.',
      badge: 'OUR MISSION',
      icon: <GrindrLogo iconOnly size={24} color="#000" />,
      body: (
        <div className="space-y-4 text-sm text-neutral-300 leading-relaxed">
          <p>
            Grindr is the world&apos;s leading social networking app for gay, bi, trans, and queer people. Since its launch in 2009, Grindr has grown to serve millions of daily active users in virtually every country across the globe.
          </p>
          <p>
            Whether looking for friends, dating, community, casual connections, or mutual support, Grindr makes it effortless to discover who is right around the corner or across oceans.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
            <div className="bg-white/5 p-3 rounded-xl">
              <strong className="block text-white text-base font-black">13M+</strong>
              <span className="text-neutral-400">Monthly Active Users</span>
            </div>
            <div className="bg-white/5 p-3 rounded-xl">
              <strong className="block text-white text-base font-black">190+</strong>
              <span className="text-neutral-400">Countries & Territories</span>
            </div>
          </div>
        </div>
      ),
    },
    equality: {
      title: 'Grindr for Equality',
      subtitle: 'Advancing health, safety, and human rights worldwide.',
      badge: 'GLOBAL ADVOCACY',
      icon: <Heart className="w-5 h-5 text-red-500 fill-red-500" />,
      body: (
        <div className="space-y-4 text-sm text-neutral-300 leading-relaxed">
          <p>
            <strong>Grindr for Equality (G4E)</strong> is an evergreen initiative that leverages Grindr&apos;s global reach to promote justice, health equity, and safety for LGBTQ+ communities everywhere.
          </p>
          <ul className="space-y-2 text-xs">
            <li className="flex items-start gap-2 bg-white/5 p-2.5 rounded-xl">
              <span className="text-[#ffce00] font-bold">✓</span>
              <span><strong>Free at-home HIV test kits</strong> distributed to thousands across dozens of partner clinics.</span>
            </li>
            <li className="flex items-start gap-2 bg-white/5 p-2.5 rounded-xl">
              <span className="text-[#ffce00] font-bold">✓</span>
              <span><strong>Safety Alerts</strong> warning users when local regimes or hostilities threaten personal security.</span>
            </li>
            <li className="flex items-start gap-2 bg-white/5 p-2.5 rounded-xl">
              <span className="text-[#ffce00] font-bold">✓</span>
              <span><strong>Direct Relief & Asylum grants</strong> supporting grassroots queer activists worldwide.</span>
            </li>
          </ul>
        </div>
      ),
    },
    careers: {
      title: 'Careers at Grindr',
      subtitle: 'Build tech that connects millions with pride and purpose.',
      badge: 'WE ARE HIRING',
      icon: <Briefcase className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-4 text-sm text-neutral-300 leading-relaxed">
          <p>
            We are a passionate team distributed remotely around the world. We offer comprehensive health benefits, generous equity, parental leave, and an inclusive culture.
          </p>
          <div className="space-y-2 pt-1 text-xs">
            <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between">
              <div>
                <strong className="text-white block">Senior Full-Stack Engineer</strong>
                <span className="text-neutral-400">Remote · Engineering</span>
              </div>
              <a
                href="mailto:careers@grindr.com?subject=Application%3A%20Senior%20Full-Stack%20Engineer"
                className="px-2.5 py-1 bg-[#ffce00]/20 hover:bg-[#ffce00]/30 text-[#ffce00] rounded-lg font-bold transition-colors"
              >
                Apply
              </a>
            </div>
            <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between">
              <div>
                <strong className="text-white block">Product Designer (Design Systems)</strong>
                <span className="text-neutral-400">Remote · Design</span>
              </div>
              <a
                href="mailto:careers@grindr.com?subject=Application%3A%20Product%20Designer"
                className="px-2.5 py-1 bg-[#ffce00]/20 hover:bg-[#ffce00]/30 text-[#ffce00] rounded-lg font-bold transition-colors"
              >
                Apply
              </a>
            </div>
            <div className="p-3 bg-white/5 rounded-xl border border-white/5 flex items-center justify-between">
              <div>
                <strong className="text-white block">Community Trust & Safety Manager</strong>
                <span className="text-neutral-400">London / Remote · Operations</span>
              </div>
              <a
                href="mailto:careers@grindr.com?subject=Application%3A%20Trust%20%26%20Safety%20Manager"
                className="px-2.5 py-1 bg-[#ffce00]/20 hover:bg-[#ffce00]/30 text-[#ffce00] rounded-lg font-bold transition-colors"
              >
                Apply
              </a>
            </div>
          </div>
        </div>
      ),
    },
    advertise: {
      title: 'Advertise with Grindr',
      subtitle: 'Reach a hyper-engaged, loyal LGBTQ+ audience.',
      badge: 'PARTNERSHIPS',
      icon: <Users className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-4 text-sm text-neutral-300 leading-relaxed">
          <p>
            From native sponsored message cards and interstitial takeovers to geo-targeted event banners, Grindr connects brands with an audience of high purchasing power and cultural influence.
          </p>
          <div className="bg-white/5 p-4 rounded-2xl text-xs space-y-2">
            <p><strong>Over 80%</strong> of our users report high affinity for brands that authentically champion LGBTQ+ causes.</p>
            <p>Ready to launch your campaign? Contact our global brand solutions team at <strong>advertise@grindr.com</strong>.</p>
          </div>
        </div>
      ),
    },
    help: {
      title: 'Safety & Help Center',
      subtitle: 'Your privacy and security are our highest priority.',
      badge: 'SAFETY FIRST',
      icon: <Shield className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-4 text-sm text-neutral-300 leading-relaxed">
          <p>
            Here are essential tips to stay safe while meeting people online and in person:
          </p>
          <ul className="space-y-2 text-xs">
            <li className="bg-white/5 p-3 rounded-xl">
              <strong className="text-white block mb-0.5">Meet in Public First</strong>
              <span>Always meet a new connection in a well-lit public space like a café or lounge before meeting privately.</span>
            </li>
            <li className="bg-white/5 p-3 rounded-xl">
              <strong className="text-white block mb-0.5">Protect Your Discretion</strong>
              <span>You control your location precision. Use the &apos;Show Distance&apos; toggle in settings to hide exact meter distance.</span>
            </li>
            <li className="bg-white/5 p-3 rounded-xl">
              <strong className="text-white block mb-0.5">Block and Report Unwanted Behavior</strong>
              <span>Our 24/7 moderation team investigates reports within minutes to keep the community welcoming.</span>
            </li>
          </ul>
        </div>
      ),
    },
    blog: {
      title: 'Grindr Blog & Culture',
      subtitle: 'Stories, sex-positivity, queer art, and dating guides.',
      badge: 'EDITORIAL',
      icon: <GrindrLogo iconOnly size={24} color="#000" />,
      body: (
        <div className="space-y-3 text-sm text-neutral-300 leading-relaxed">
          <div className="p-3 bg-white/5 rounded-2xl border border-white/5">
            <span className="text-[10px] text-[#ffce00] font-bold uppercase">Guide</span>
            <h4 className="text-white font-bold text-sm">Navigating Digital Communities: A Member&apos;s Playbook</h4>
            <p className="text-xs text-neutral-400 mt-1">Tips on finding local spots, clubs, and community wherever you go.</p>
          </div>
          <div className="p-3 bg-white/5 rounded-2xl border border-white/5">
            <span className="text-[10px] text-[#ffce00] font-bold uppercase">Health</span>
            <h4 className="text-white font-bold text-sm">The 2026 Guide to PrEP, Doxy-PEP & Sexual Health</h4>
            <p className="text-xs text-neutral-400 mt-1">Everything you need to know about proactive sexual wellness.</p>
          </div>
        </div>
      ),
    },
    terms: {
      title: 'Terms of Service',
      subtitle: 'Effective January 1, 2026 · Member Agreement & Platform Rules',
      badge: 'LEGAL AGREEMENT',
      icon: <FileText className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-3 text-xs text-neutral-300 leading-relaxed max-h-72 overflow-y-auto pr-1">
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">1. Eligibility (18+ Only)</strong>
            <p>
              By accessing or using Grindr Web, you affirm that you are at least 18 years of age (or the age of majority in your jurisdiction) and legally permitted to use adult social networking services.
            </p>
          </div>
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">2. Account Discretion & Conduct</strong>
            <p>
              Members are responsible for maintaining the confidentiality of their login credentials and all activity conducted through their browser session. Harassment, impersonation, non-consensual sharing of private media, and unlawful solicitation are strictly prohibited.
            </p>
          </div>
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">3. Moderation & Enforcement</strong>
            <p>
              We reserve the right to review flagged profiles and suspend or terminate access immediately when community safety rules or applicable laws are violated.
            </p>
          </div>
        </div>
      ),
    },
    privacy: {
      title: 'Privacy & Data Choices',
      subtitle: 'How we protect your identity, location, and private conversations.',
      badge: 'PRIVACY NOTICE',
      icon: <Lock className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-3 text-xs text-neutral-300 leading-relaxed max-h-72 overflow-y-auto pr-1">
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">Private Session Isolation</strong>
            <p>
              Each visitor browser session operates under an isolated session identifier so private messages, view-once photos, and voice notes stay strictly between you and the profile you contact.
            </p>
          </div>
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">Consumer Health & Discretion Controls</strong>
            <p>
              Health fields such as PrEP status and last tested dates are optional and displayed only with your explicit profile preferences. You may hide exact meter distance or enable Incognito mode at any time inside settings.
            </p>
          </div>
          <div className="p-3 bg-white/5 rounded-xl space-y-1">
            <strong className="text-white block">Your Privacy Rights (Do Not Sell or Share)</strong>
            <p>
              We do not sell personal contact data to third-party brokers. To request data deletion or update your privacy preferences, contact <strong>privacy@grindr.com</strong>.
            </p>
          </div>
        </div>
      ),
    },
    guidelines: {
      title: 'Community Guidelines',
      subtitle: 'Keeping every connection respectful, consensual, and safe.',
      badge: 'COMMUNITY STANDARDS',
      icon: <Scale className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-2.5 text-xs text-neutral-300 leading-relaxed">
          <div className="p-3 bg-white/5 rounded-xl">
            <strong className="text-[#ffce00] block mb-0.5">Consent & Mutual Respect</strong>
            <span>Communicate clearly, respect boundaries, and accept &quot;no&quot; gracefully. Zero tolerance for hate speech, racism, transphobia, or body-shaming.</span>
          </div>
          <div className="p-3 bg-white/5 rounded-xl">
            <strong className="text-[#ffce00] block mb-0.5">Authentic Representation</strong>
            <span>Use accurate photos and honest profile stats. Respect view-once expiring media—never screenshot or redistribute private photos.</span>
          </div>
          <div className="p-3 bg-white/5 rounded-xl">
            <strong className="text-[#ffce00] block mb-0.5">Report Concerns Immediately</strong>
            <span>Use the Report & Block buttons inside any profile modal to alert our trust &amp; safety team immediately.</span>
          </div>
        </div>
      ),
    },
    contact: {
      title: 'Contact & Support',
      subtitle: 'Direct channels for member support, safety, and inquiries.',
      badge: 'GET IN TOUCH',
      icon: <Mail className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-3 text-xs text-neutral-300 leading-relaxed">
          <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
            <strong className="text-white block">24/7 Member Support & Safety</strong>
            <p className="text-neutral-400">Account assistance, billing questions, or urgent safety escalations:</p>
            <a href="mailto:help@grindr.com" className="text-[#ffce00] font-bold hover:underline inline-block mt-1">
              help@grindr.com
            </a>
          </div>
          <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
            <strong className="text-white block">Privacy & Legal Compliance</strong>
            <p className="text-neutral-400">Data access requests, privacy inquiries, or law enforcement compliance:</p>
            <a href="mailto:privacy@grindr.com" className="text-[#ffce00] font-bold hover:underline inline-block mt-1">
              privacy@grindr.com
            </a>
          </div>
          <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1">
            <strong className="text-white block">Media & Brand Partnerships</strong>
            <a href="mailto:press@grindr.com" className="text-[#ffce00] font-bold hover:underline inline-block">
              press@grindr.com
            </a>
          </div>
        </div>
      ),
    },
    investors: {
      title: 'Investor Relations',
      subtitle: 'Financial transparency and long-term global growth.',
      badge: 'CORPORATE',
      icon: <TrendingUp className="w-5 h-5 text-black" />,
      body: (
        <div className="space-y-3 text-xs text-neutral-300 leading-relaxed">
          <p className="text-sm">
            Grindr Inc. (NYSE: GRND) is the global social network dedicated to connecting the LGBTQ+ community worldwide through high-retention subscription products and brand partnerships.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="bg-white/5 p-3 rounded-xl border border-white/10">
              <strong className="block text-[#ffce00] text-sm font-black">NYSE: GRND</strong>
              <span className="text-neutral-400">Publicly Listed Equity</span>
            </div>
            <div className="bg-white/5 p-3 rounded-xl border border-white/10">
              <strong className="block text-white text-sm font-black">Global Reach</strong>
              <span className="text-neutral-400">190+ Countries Active</span>
            </div>
          </div>
          <p className="text-neutral-400 pt-1">
            For institutional filings, quarterly earnings releases, and shareholder inquiries, reach our investor desk at{' '}
            <strong className="text-white">investors@grindr.com</strong>.
          </p>
        </div>
      ),
    },
  };

  const current = contentMap[type] || contentMap.help;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-[#161618] border border-white/10 rounded-3xl shadow-2xl p-6 sm:p-8 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 text-neutral-400 hover:text-white rounded-full bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-[#ffce00] flex items-center justify-center font-black shrink-0">
            {current.icon}
          </div>
          <div>
            <span className="text-[10px] font-black tracking-widest uppercase text-[#ffce00] block">
              {current.badge}
            </span>
            <h2 className="text-2xl font-black text-white tracking-tight">{current.title}</h2>
          </div>
        </div>

        <p className="text-neutral-400 text-xs mb-5">{current.subtitle}</p>

        {current.body}

        <div className="mt-6 pt-4 border-t border-white/10 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-white/10 hover:bg-white/15 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
