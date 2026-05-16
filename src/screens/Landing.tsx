import { useEffect, useState } from 'react';
import {
  Brain, Home, Menu, X, Phone, Mail, MapPin, Facebook,
  MessageCircle, Send, CheckCircle2, ArrowRight, Star, ChevronRight,
} from 'lucide-react';
import { useLang } from '../i18n';

type Lang = 'ka' | 'en';

interface LandingProps {
  onGoToLogin: () => void;        // staff login → /login (footer)
  onGoToParentLogin: () => void;  // parent login → /parent-login (header)
}

const COPY: Record<Lang, {
  nav: { home: string; about: string; services: string; contact: string; signIn: string };
  hero: { title: string; subtitle: string; body: string; cta1: string; cta2: string };
  stats: { followers: string; positive: string; reviews: string; years: string;
           followersLabel: string; positiveLabel: string; reviewsLabel: string; yearsLabel: string };
  about: { tag: string; title: string; p1: string; p2: string; b1: string; b2: string; b3: string };
  services: {
    tag: string; title: string; subtitle: string;
    s1Title: string; s1Body: string; s1Items: string[]; s1Cta: string;
    s2Title: string; s2Body: string; s2Items: string[]; s2Cta: string;
  };
  reviews: {
    title: string; badge: string;
    r1: { quote: string; name: string }; r2: { quote: string; name: string }; r3: { quote: string; name: string };
  };
  contact: {
    title: string; subtitle: string; phone: string; email: string; location: string;
    formName: string; formPhone: string; formMessage: string; formSubmit: string; formSent: string;
  };
  footer: { rights: string; quickLinks: string; staffLogin: string };
}> = {
  ka: {
    nav: { home: 'მთავარი', about: 'ჩვენ შესახებ', services: 'სერვისები', contact: 'კონტაქტი', signIn: 'მშობლის შესვლა' },
    hero: {
      title: 'კეთილი იყოს თქვენი მობრძანება ლია სახლში',
      subtitle: 'ფსიქოლოგიური მომსახურების ცენტრი ბავშვებისა და ოჯახებისთვის',
      body: 'ჩვენ ვუზრუნველყოფთ უსაფრთხო, თბილ და განვითარების ხელშემწყობ გარემოს. სერტიფიცირებული სპეციალისტები ეხმარებიან ბავშვებსა და ოჯახებს ინდივიდუალური მიდგომით.',
      cta1: 'დაგვიკავშირდით',
      cta2: 'ჩვენი სერვისები',
    },
    stats: {
      followers: '10,000+', positive: '100%', reviews: '15+', years: '5+',
      followersLabel: 'Facebook ფოლოვერი',
      positiveLabel: 'დადებითი შეფასება',
      reviewsLabel: 'წარმატებული რეცენზია',
      yearsLabel: 'წლის გამოცდილება',
    },
    about: {
      tag: 'ჩვენ შესახებ',
      title: 'ვინ ვართ ჩვენ',
      p1: 'ლია სახლი • Open House ფსიქოლოგიური მომსახურების ცენტრია ქუთაისში. ჩვენი მისიაა, ბავშვებსა და ოჯახებს მივცეთ პროფესიონალური მხარდაჭერა მზრუნველი გარემოს ფარგლებში.',
      p2: 'წლების განმავლობაში ჩვენ დავეხმარეთ ასობით ოჯახს მტკიცებულებებზე დაფუძნებული მეთოდებითა და თბილი ადამიანური მიდგომით.',
      b1: 'სერტიფიცირებული სპეციალისტები',
      b2: 'ინდივიდუალური მიდგომა ყველა ბავშვისთვის',
      b3: 'მტკიცებულებებზე დაფუძნებული მეთოდები',
    },
    services: {
      tag: 'ჩვენი სერვისები',
      title: 'რას გთავაზობთ',
      subtitle: 'ვის ვემსახურებით',
      s1Title: 'ფსიქოლოგიური და ფსიქიატრიული მომსახურება',
      s1Body: 'ინდივიდუალური კონსულტაციები, თერაპია და მხარდაჭერა ბავშვებისთვის, მოზარდებისა და ოჯახებისთვის.',
      s1Items: ['კონსულტაცია', 'ფსიქოთერაპია', 'შეფასება', 'ფსიქიატრიული მხარდაჭერა'],
      s1Cta: 'გაიგე მეტი',
      s2Title: 'დღის ცენტრი ბავშვებისთვის',
      s2Body: 'უსაფრთხო და განვითარების ხელშემწყობი გარემო პროფესიონალების მეთვალყურეობით.',
      s2Items: ['ABA თერაპია', 'არტ-თერაპია', 'სოციალური უნარები', 'ჯგუფური აქტივობები'],
      s2Cta: 'გაიგე მეტი',
    },
    reviews: {
      title: 'რას ამბობენ ჩვენი მომხმარებლები',
      badge: '⭐ 100% დადებითი შეფასება — 15 მიმოხილვა',
      r1: { quote: 'ჩემი შვილისთვის Open House გახდა მეორე სახლი. სპეციალისტები ნამდვილად ზრუნავენ.', name: 'ნინო, დედა' },
      r2: { quote: 'პროფესიონალური მიდგომა და თბილი გარემო. ვურჩევ ყველა ოჯახს.', name: 'გიორგი, მამა' },
      r3: { quote: 'შესანიშნავი გუნდი, რომელიც ნამდვილად ცვლის ცხოვრებას.', name: 'თამარ, დედა' },
    },
    contact: {
      title: 'დაგვიკავშირდით',
      subtitle: 'ვუპასუხებთ ნებისმიერ შეკითხვას',
      phone: '551 80 04 04', email: 'openhousekutaisi@gmail.com', location: 'ქუთაისი, საქართველო',
      formName: 'სახელი',
      formPhone: 'ტელეფონი',
      formMessage: 'შეტყობინება',
      formSubmit: 'გაგზავნა',
      formSent: 'შეტყობინება გაგზავნილია. მალე დაგიკავშირდებით.',
    },
    footer: { rights: '© 2026 ლია სახლი • Open House. ყველა უფლება დაცულია.', quickLinks: 'სწრაფი ლინკები', staffLogin: 'თანამშრომლის შესვლა' },
  },
  en: {
    nav: { home: 'Home', about: 'About', services: 'Services', contact: 'Contact', signIn: 'Parent sign-in' },
    hero: {
      title: 'Welcome to Lia House',
      subtitle: 'Psychological services center for children and families',
      body: 'We provide a safe, warm, and developmentally supportive environment. Certified specialists help children and families with an individual approach.',
      cta1: 'Contact us',
      cta2: 'Our services',
    },
    stats: {
      followers: '10,000+', positive: '100%', reviews: '15+', years: '5+',
      followersLabel: 'Facebook followers',
      positiveLabel: 'Positive rating',
      reviewsLabel: 'Successful reviews',
      yearsLabel: 'Years of experience',
    },
    about: {
      tag: 'About us', title: 'Who we are',
      p1: 'Lia House • Open House is a psychological services center in Kutaisi. Our mission is to provide children and families with professional support in a caring environment.',
      p2: 'Over the years we have helped hundreds of families with evidence-based methods and a warm human approach.',
      b1: 'Certified specialists',
      b2: 'Individual approach for every child',
      b3: 'Evidence-based methods',
    },
    services: {
      tag: 'Our services', title: 'What we offer', subtitle: 'Who we serve',
      s1Title: 'Psychological and psychiatric services',
      s1Body: 'Individual consultations, therapy and support for children, adolescents and families.',
      s1Items: ['Consultation', 'Psychotherapy', 'Assessment', 'Psychiatric support'],
      s1Cta: 'Learn more',
      s2Title: 'Day care center for children',
      s2Body: 'A safe and developmentally supportive environment under professional supervision.',
      s2Items: ['ABA therapy', 'Art therapy', 'Social skills', 'Group activities'],
      s2Cta: 'Learn more',
    },
    reviews: {
      title: 'What our clients say',
      badge: '⭐ 100% positive rating — 15 reviews',
      r1: { quote: 'Open House became a second home for my child. The specialists genuinely care.', name: 'Nino, mother' },
      r2: { quote: 'Professional approach and warm environment. I recommend it to every family.', name: 'Giorgi, father' },
      r3: { quote: 'A wonderful team that truly changes lives.', name: 'Tamar, mother' },
    },
    contact: {
      title: 'Get in touch', subtitle: 'We answer any question',
      phone: '551 80 04 04', email: 'openhousekutaisi@gmail.com', location: 'Kutaisi, Georgia',
      formName: 'Name', formPhone: 'Phone', formMessage: 'Message',
      formSubmit: 'Send',
      formSent: 'Message sent. We will contact you soon.',
    },
    footer: { rights: '© 2026 Lia House • Open House. All rights reserved.', quickLinks: 'Quick links', staffLogin: 'Staff sign-in' },
  },
};

const PRIMARY = '#14776B';
const DARK = '#0F2A2E';
const DARKER = '#0A1F22';
const SOFT = '#F5F9F8';
const HERO_IMAGES = ['/page/1.jpg', '/page/2.jpg', '/page/3.jpg', '/page/4.jpg'];
const ABOUT_IMAGES = ['/us/us1.jpg', '/us/us2.jpg', '/us/us3.jpg', '/us/us4.jpg'];

function Logo({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/logo.png"
      alt="Open House"
      style={{ width: size, height: size }}
      className="object-cover rounded-full"
    />
  );
}

function Header({ lang, setLang, onGoToParentLogin, copy }: {
  lang: Lang; setLang: (l: Lang) => void; onGoToParentLogin: () => void; copy: typeof COPY['ka'];
}) {
  const [open, setOpen] = useState(false);

  const links = [
    { href: '#home', label: copy.nav.home },
    { href: '#about', label: copy.nav.about },
    { href: '#services', label: copy.nav.services },
    { href: '#contact', label: copy.nav.contact },
  ];

  return (
    <header className="sticky top-0 z-50 backdrop-blur" style={{ background: `${DARK}EE` }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <a href="#home" className="flex items-center gap-3 text-white">
          <Logo size={36} />
          <span className="font-semibold tracking-tight">Open House</span>
        </a>

        <nav className="hidden md:flex items-center gap-8">
          {links.map(l => (
            <a key={l.href} href={l.href}
               className="text-sm text-white/80 hover:text-white transition-colors">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <select value={lang} onChange={e => setLang(e.target.value as Lang)}
                  className="bg-transparent text-white/90 text-sm border border-white/20 rounded-md px-2 py-1 focus:outline-none focus:border-white/50">
            <option value="ka" className="text-slate-900">ქართული</option>
            <option value="en" className="text-slate-900">English</option>
          </select>
          <button onClick={onGoToParentLogin}
                  className="text-sm font-medium text-white px-4 py-2 rounded-lg transition-transform hover:scale-[1.02]"
                  style={{ background: PRIMARY }}>
            {copy.nav.signIn}
          </button>
        </div>

        <button onClick={() => setOpen(o => !o)} className="md:hidden text-white p-2" aria-label="menu">
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {open && (
        <div className="md:hidden border-t border-white/10 px-4 py-3 space-y-3" style={{ background: DARK }}>
          {links.map(l => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}
               className="block text-white/85 text-sm py-1">{l.label}</a>
          ))}
          <div className="flex items-center justify-between pt-3 border-t border-white/10">
            <select value={lang} onChange={e => setLang(e.target.value as Lang)}
                    className="bg-transparent text-white/90 text-sm border border-white/20 rounded-md px-2 py-1">
              <option value="ka" className="text-slate-900">ქართული</option>
              <option value="en" className="text-slate-900">English</option>
            </select>
            <button onClick={() => { setOpen(false); onGoToParentLogin(); }}
                    className="text-sm font-medium text-white px-4 py-2 rounded-lg"
                    style={{ background: PRIMARY }}>
              {copy.nav.signIn}
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

function HeroIllustration() {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex(index => (index + 1) % HERO_IMAGES.length);
    }, 10000);

    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="relative w-full max-w-md mx-auto overflow-hidden rounded-[28px] shadow-2xl aspect-[4/3] bg-white/5">
      {HERO_IMAGES.map((src, index) => (
        <img
          key={src}
          src={src}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            index === activeIndex ? 'opacity-100' : 'opacity-0'
          }`}
          aria-hidden={index !== activeIndex}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" />
      <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-2">
        {HERO_IMAGES.map((src, index) => (
          <span
            key={src}
            className={`h-1.5 rounded-full transition-all ${
              index === activeIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/50'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function AboutGallery() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [aspectRatio, setAspectRatio] = useState('4 / 3');
  const [imageRatios, setImageRatios] = useState<Record<number, string>>({});

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveIndex(index => (index + 1) % ABOUT_IMAGES.length);
    }, 10000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (imageRatios[activeIndex]) {
      setAspectRatio(imageRatios[activeIndex]);
    }
  }, [activeIndex, imageRatios]);

  return (
    <div
      className="relative rounded-3xl overflow-hidden shadow-lg bg-white transition-[aspect-ratio] duration-500 max-h-[520px]"
      style={{ aspectRatio }}
    >
      {ABOUT_IMAGES.map((src, index) => (
        <img
          key={src}
          src={src}
          alt=""
          onLoad={(event) => {
            const image = event.currentTarget;
            const ratio = `${image.naturalWidth} / ${image.naturalHeight}`;
            setImageRatios(prev => ({ ...prev, [index]: ratio }));
            if (index === activeIndex) setAspectRatio(ratio);
          }}
          className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ${
            index === activeIndex ? 'opacity-100' : 'opacity-0'
          }`}
          aria-hidden={index !== activeIndex}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent" />
      <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-2">
        {ABOUT_IMAGES.map((src, index) => (
          <span
            key={src}
            className={`h-1.5 rounded-full transition-all ${
              index === activeIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/55'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

function Hero({ copy }: { copy: typeof COPY['ka'] }) {
  return (
    <section id="home" style={{ background: DARK }} className="relative overflow-hidden text-white">
      <img
        src="/backpage.jpg"
        alt=""
        aria-hidden
        className="absolute inset-0 h-full w-full scale-105 object-cover opacity-95"
      />
      <div className="absolute inset-0 bg-[#0F2A2E]/10" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0F2A2E]/60 via-[#0F2A2E]/15 to-[#0F2A2E]/10" />
      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24 grid lg:grid-cols-2 gap-10 items-center">
        <div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-tight tracking-tight text-white drop-shadow-lg">
            {copy.hero.title}
          </h1>
          <p className="mt-4 text-lg font-medium text-white drop-shadow-md">
            {copy.hero.subtitle}
          </p>
          <p className="mt-6 text-white leading-relaxed max-w-xl drop-shadow-md">
            {copy.hero.body}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#contact"
               className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-medium text-white shadow-lg shadow-black/30 transition-transform hover:scale-[1.02]"
               style={{ background: PRIMARY }}>
              {copy.hero.cta1} <ArrowRight size={16} />
            </a>
            <a href="#services"
               className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-medium text-white border border-white/50 bg-white/10 backdrop-blur-sm hover:bg-white/20 transition-colors">
              {copy.hero.cta2}
            </a>
          </div>
        </div>
        <div className="order-first lg:order-last">
          <HeroIllustration />
        </div>
      </div>
    </section>
  );
}

function Stats({ copy }: { copy: typeof COPY['ka'] }) {
  const items = [
    { value: copy.stats.followers, label: copy.stats.followersLabel },
    { value: copy.stats.positive,  label: copy.stats.positiveLabel },
    { value: copy.stats.reviews,   label: copy.stats.reviewsLabel },
    { value: copy.stats.years,     label: copy.stats.yearsLabel },
  ];
  return (
    <section style={{ background: SOFT }}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-2 md:grid-cols-4 gap-6">
        {items.map(s => (
          <div key={s.label} className="text-center">
            <div className="text-3xl sm:text-4xl font-bold" style={{ color: PRIMARY }}>{s.value}</div>
            <div className="mt-1 text-sm" style={{ color: DARK }}>{s.label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function About({ copy }: { copy: typeof COPY['ka'] }) {
  const bullets = [copy.about.b1, copy.about.b2, copy.about.b3];
  return (
    <section id="about" style={{ background: SOFT }} className="py-16 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-10 items-center">
        <AboutGallery />
        <div>
          <div className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: PRIMARY }}>
            {copy.about.tag}
          </div>
          <h2 className="text-3xl lg:text-4xl font-bold" style={{ color: DARK }}>{copy.about.title}</h2>
          <p className="mt-4 leading-relaxed" style={{ color: '#3A4A4D' }}>{copy.about.p1}</p>
          <p className="mt-3 leading-relaxed" style={{ color: '#3A4A4D' }}>{copy.about.p2}</p>
          <ul className="mt-6 space-y-3">
            {bullets.map(b => (
              <li key={b} className="flex items-start gap-3">
                <CheckCircle2 size={20} style={{ color: PRIMARY }} className="mt-0.5 flex-shrink-0" />
                <span style={{ color: DARK }}>{b}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function ServiceCard({ icon, title, body, items, cta }: {
  icon: React.ReactNode; title: string; body: string; items: string[]; cta: string;
}) {
  return (
    <div className="group bg-white rounded-3xl p-8 shadow-sm border border-slate-100 hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
      <div className="w-14 h-14 rounded-2xl flex items-center justify-center mb-5"
           style={{ background: `${PRIMARY}15`, color: PRIMARY }}>
        {icon}
      </div>
      <h3 className="text-xl font-semibold" style={{ color: DARK }}>{title}</h3>
      <p className="mt-3 text-sm leading-relaxed" style={{ color: '#5A6A6D' }}>{body}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {items.map(it => (
          <span key={it} className="text-xs px-3 py-1 rounded-full" style={{ background: SOFT, color: DARK }}>{it}</span>
        ))}
      </div>
      <a href="#contact" className="mt-6 inline-flex items-center gap-1 text-sm font-medium group-hover:gap-2 transition-all"
         style={{ color: PRIMARY }}>
        {cta} <ChevronRight size={16} />
      </a>
    </div>
  );
}

function Services({ copy }: { copy: typeof COPY['ka'] }) {
  return (
    <section id="services" className="py-16 lg:py-24 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <div className="text-xs font-medium uppercase tracking-wider mb-2" style={{ color: PRIMARY }}>
            {copy.services.tag}
          </div>
          <h2 className="text-3xl lg:text-4xl font-bold" style={{ color: DARK }}>{copy.services.title}</h2>
          <p className="mt-2 text-sm" style={{ color: '#5A6A6D' }}>{copy.services.subtitle}</p>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          <ServiceCard
            icon={<Brain size={28} />}
            title={copy.services.s1Title}
            body={copy.services.s1Body}
            items={copy.services.s1Items}
            cta={copy.services.s1Cta}
          />
          <ServiceCard
            icon={<Home size={28} />}
            title={copy.services.s2Title}
            body={copy.services.s2Body}
            items={copy.services.s2Items}
            cta={copy.services.s2Cta}
          />
        </div>
      </div>
    </section>
  );
}

function Reviews({ copy }: { copy: typeof COPY['ka'] }) {
  const list = [copy.reviews.r1, copy.reviews.r2, copy.reviews.r3];
  return (
    <section style={{ background: SOFT }} className="py-16 lg:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-10">
          <h2 className="text-3xl lg:text-4xl font-bold" style={{ color: DARK }}>{copy.reviews.title}</h2>
          <div className="inline-flex items-center gap-2 mt-3 px-4 py-1.5 rounded-full text-sm"
               style={{ background: `${PRIMARY}15`, color: PRIMARY }}>
            {copy.reviews.badge}
          </div>
        </div>
        <div className="grid md:grid-cols-3 gap-5">
          {list.map((r, i) => (
            <div key={i} className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
              <div className="flex gap-1 mb-3">
                {[0,1,2,3,4].map(s => <Star key={s} size={16} fill={PRIMARY} stroke={PRIMARY} />)}
              </div>
              <p className="leading-relaxed text-sm" style={{ color: DARK }}>"{r.quote}"</p>
              <div className="mt-4 text-xs font-medium" style={{ color: '#5A6A6D' }}>— {r.name}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ContactSection({ copy }: { copy: typeof COPY['ka'] }) {
  const [form, setForm] = useState({ name: '', phone: '', message: '' });
  const [sent, setSent] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // No backend wired; this is a UI-only demo form.
    setSent(true);
    setForm({ name: '', phone: '', message: '' });
    setTimeout(() => setSent(false), 4000);
  };

  return (
    <section id="contact" style={{ background: DARK }} className="text-white py-16 lg:py-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-10">
        <div>
          <h2 className="text-3xl lg:text-4xl font-bold">{copy.contact.title}</h2>
          <p className="mt-2" style={{ color: '#7AC7B8' }}>{copy.contact.subtitle}</p>

          <div className="mt-8 space-y-4">
            <a href={`tel:${copy.contact.phone.replace(/\s/g, '')}`}
               className="flex items-center gap-3 group">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: PRIMARY }}>
                <Phone size={18} />
              </span>
              <span className="group-hover:underline">{copy.contact.phone}</span>
            </a>
            <a href={`mailto:${copy.contact.email}`}
               className="flex items-center gap-3 group">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: PRIMARY }}>
                <Mail size={18} />
              </span>
              <span className="group-hover:underline">{copy.contact.email}</span>
            </a>
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: PRIMARY }}>
                <MapPin size={18} />
              </span>
              <span>{copy.contact.location}</span>
            </div>
          </div>

          <div className="mt-8 flex items-center gap-3">
            <a href="https://facebook.com/" target="_blank" rel="noreferrer"
               className="w-11 h-11 rounded-xl flex items-center justify-center border border-white/20 hover:bg-white/10 transition-colors">
              <Facebook size={18} />
            </a>
            <a href="https://wa.me/995551800404" target="_blank" rel="noreferrer"
               className="w-11 h-11 rounded-xl flex items-center justify-center border border-white/20 hover:bg-white/10 transition-colors">
              <MessageCircle size={18} />
            </a>
            <a href="https://m.me/" target="_blank" rel="noreferrer"
               className="w-11 h-11 rounded-xl flex items-center justify-center border border-white/20 hover:bg-white/10 transition-colors">
              <Send size={18} />
            </a>
          </div>
        </div>

        <form onSubmit={submit} className="bg-white/5 backdrop-blur rounded-2xl p-6 border border-white/10 space-y-4">
          <div>
            <label className="block text-xs mb-1.5 text-white/70">{copy.contact.formName}</label>
            <input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                   className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/50" />
          </div>
          <div>
            <label className="block text-xs mb-1.5 text-white/70">{copy.contact.formPhone}</label>
            <input required value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}
                   className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/50" />
          </div>
          <div>
            <label className="block text-xs mb-1.5 text-white/70">{copy.contact.formMessage}</label>
            <textarea required rows={4} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })}
                      className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2.5 text-sm text-white placeholder-white/40 focus:outline-none focus:border-white/50" />
          </div>
          <button type="submit"
                  className="w-full py-3 rounded-lg font-medium text-white transition-transform hover:scale-[1.01]"
                  style={{ background: PRIMARY }}>
            {copy.contact.formSubmit}
          </button>
          {sent && (
            <div className="text-sm text-center px-3 py-2 rounded-lg" style={{ background: `${PRIMARY}30`, color: '#BFEDDF' }}>
              {copy.contact.formSent}
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

function Footer({ copy, onGoToLogin }: { copy: typeof COPY['ka']; onGoToLogin: () => void }) {
  return (
    <footer style={{ background: DARKER }} className="text-white/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid md:grid-cols-3 gap-8 items-center">
        <div className="flex items-center gap-3">
          <Logo size={32} />
          <div>
            <div className="text-white font-medium">Open House</div>
            <div className="text-xs text-white/60">{copy.footer.rights}</div>
          </div>
        </div>
        <div className="md:text-center">
          <div className="text-xs uppercase tracking-wider text-white/50 mb-2">{copy.footer.quickLinks}</div>
          <div className="flex md:justify-center gap-4 text-sm">
            <a href="#about" className="hover:text-white">{copy.nav.about}</a>
            <a href="#services" className="hover:text-white">{copy.nav.services}</a>
            <a href="#contact" className="hover:text-white">{copy.nav.contact}</a>
          </div>
        </div>
        <div className="md:text-right">
          <button onClick={onGoToLogin}
                  className="inline-flex items-center gap-1 text-sm text-white/70 hover:text-white transition-colors">
            {copy.footer.staffLogin} <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </footer>
  );
}

export function Landing({ onGoToLogin, onGoToParentLogin }: LandingProps) {
  const { lang, setLang } = useLang();
  const copy = COPY[lang];

  // Smooth scroll for anchor navigation; CSS-only fallback also via html { scroll-behavior }.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const a = target.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!a) return;
      const id = a.getAttribute('href')?.slice(1);
      if (!id) return;
      const el = document.getElementById(id);
      if (el) {
        e.preventDefault();
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  return (
    <div className="min-h-screen flex flex-col" style={{ fontFamily: '"Noto Sans Georgian", "FiraGO", system-ui, sans-serif' }}>
      <Header lang={lang} setLang={setLang} onGoToParentLogin={onGoToParentLogin} copy={copy} />
      <main className="flex-1">
        <Hero copy={copy} />
        <Stats copy={copy} />
        <About copy={copy} />
        <Services copy={copy} />
        <Reviews copy={copy} />
        <ContactSection copy={copy} />
      </main>
      <Footer copy={copy} onGoToLogin={onGoToLogin} />
    </div>
  );
}
