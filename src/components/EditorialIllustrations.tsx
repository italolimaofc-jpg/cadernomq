import { cn } from "@/lib/utils";

/**
 * 3D-styled open book with crimson leather cover, cream layered pages,
 * and satin red ribbon bookmark for the Painel "Retome seu estudo" hero.
 */
export function OpenBookHeroIllustration({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 260 190"
      fill="none"
      className={cn("select-none drop-shadow-[0_18px_28px_rgba(0,0,0,0.55)]", className)}
    >
      <defs>
        <linearGradient id="ob-cover" x1="20" y1="30" x2="240" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5D1B28" />
          <stop offset="55%" stopColor="#3F141D" />
          <stop offset="100%" stopColor="#260C12" />
        </linearGradient>
        <linearGradient id="ob-page-l" x1="36" y1="30" x2="132" y2="150" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F5ECE2" />
          <stop offset="72%" stopColor="#EFE2D3" />
          <stop offset="100%" stopColor="#D6BFA9" />
        </linearGradient>
        <linearGradient id="ob-page-r" x1="132" y1="30" x2="232" y2="150" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D4BAA3" />
          <stop offset="22%" stopColor="#F4EAE0" />
          <stop offset="100%" stopColor="#E6D4C0" />
        </linearGradient>
        <linearGradient id="ob-ribbon" x1="128" y1="70" x2="108" y2="184" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B81D2E" />
          <stop offset="45%" stopColor="#DF2B3E" />
          <stop offset="100%" stopColor="#9A1423" />
        </linearGradient>
      </defs>

      {/* Soft ambient shadow on surface */}
      <ellipse cx="132" cy="164" rx="108" ry="18" fill="rgba(0,0,0,0.45)" />

      {/* Hardcover base */}
      <path
        d="M22 48 C22 39 28 34 38 35 L126 42 L134 42 L222 25 C231 23 238 28 238 38 L244 128 C245 137 239 144 230 146 L136 164 L126 164 L28 148 C19 146 15 140 16 131 Z"
        fill="url(#ob-cover)"
        stroke="#7A2A3B"
        strokeWidth="1.2"
      />

      {/* Page block thickness (bottom & side edges) */}
      <path
        d="M28 134 C65 130 98 136 129 149 C164 134 198 124 232 128 L230 139 C196 135 164 145 129 158 C98 146 65 140 27 143 Z"
        fill="#C9B09A"
      />
      <path
        d="M31 128 C67 124 98 131 129 144 C164 129 198 119 231 123 L231 129 C198 125 164 135 129 150 C98 137 67 130 29 135 Z"
        fill="#DEC8B4"
      />

      {/* Left curved page */}
      <path
        d="M44 28 C78 24 108 32 130 48 L128 147 C104 131 70 124 30 128 Z"
        fill="url(#ob-page-l)"
      />
      {/* Right curved page */}
      <path
        d="M130 48 C154 27 186 17 218 19 L232 123 C196 119 162 128 128 147 Z"
        fill="url(#ob-page-r)"
      />

      {/* Subtle page ruling & spine shadow */}
      <path d="M130 48 L128 147" stroke="#9D7D65" strokeOpacity="0.45" strokeWidth="1.5" />
      <g stroke="#B89B82" strokeOpacity="0.32" strokeWidth="1.1" strokeLinecap="round">
        <path d="M55 48 C78 46 102 52 117 61" />
        <path d="M52 63 C75 61 100 67 116 76" />
        <path d="M49 78 C73 76 98 82 115 91" />
        <path d="M46 93 C71 91 96 97 114 106" />
        <path d="M144 55 C163 44 185 37 207 37" />
        <path d="M144 70 C164 59 186 52 210 52" />
        <path d="M143 85 C165 74 188 67 212 67" />
        <path d="M143 100 C166 89 190 82 215 82" />
      </g>

      {/* Center ribbon bookmark flowing over bottom edge */}
      <path
        d="M127 52 L133 52 L129 145 L117 182 L109 173 L99 178 L119 141 Z"
        fill="url(#ob-ribbon)"
      />
      <path d="M128 52 L123 142 L109 173" stroke="#FF6B7B" strokeOpacity="0.35" strokeWidth="1" />
    </svg>
  );
}

/**
 * 3D-styled stacked notebooks with red ribbon bookmarks
 * for the Área de Estudo "Retomar assunto" hero.
 */
export function StackedNotebooksHeroIllustration({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 180"
      fill="none"
      className={cn("select-none drop-shadow-[0_18px_26px_rgba(0,0,0,0.55)]", className)}
    >
      <defs>
        <linearGradient id="sn-bottom" x1="35" y1="88" x2="210" y2="160" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5D1F2C" />
          <stop offset="100%" stopColor="#351118" />
        </linearGradient>
        <linearGradient id="sn-top" x1="45" y1="22" x2="195" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F0DEC9" />
          <stop offset="65%" stopColor="#E1C6AC" />
          <stop offset="100%" stopColor="#C9A88C" />
        </linearGradient>
      </defs>

      <ellipse cx="122" cy="158" rx="90" ry="15" fill="rgba(0,0,0,0.45)" />

      {/* Bottom wine notebook */}
      <path d="M36 96 L124 62 L212 96 L124 134 Z" fill="url(#sn-bottom)" stroke="#7E2F40" strokeWidth="1.2" />
      <path d="M36 96 L124 134 L124 152 L36 113 Z" fill="#461722" />
      <path d="M124 134 L212 96 L212 114 L124 152 Z" fill="#DFCBB8" />
      <path d="M124 140 L209 103" stroke="#B79D86" strokeWidth="1.2" />
      <path d="M124 146 L209 109" stroke="#B79D86" strokeWidth="1.2" />

      {/* Bottom ribbon */}
      <path d="M72 129 L82 133 L82 162 L76 155 L70 159 Z" fill="#CB2537" />

      {/* Top cream notebook */}
      <path d="M40 58 L124 24 L206 58 L124 94 Z" fill="url(#sn-top)" stroke="#F7EBDD" strokeOpacity="0.6" strokeWidth="1.2" />
      <path d="M40 58 L124 94 L124 112 L40 75 Z" fill="#B58E71" />
      <path d="M124 94 L206 58 L206 76 L124 112 Z" fill="#F0E1D2" />
      <path d="M124 100 L203 66" stroke="#C5A990" strokeWidth="1.2" />
      <path d="M124 106 L203 72" stroke="#C5A990" strokeWidth="1.2" />

      {/* Top ribbon near spine */}
      <path d="M62 84 L73 89 L73 128 L67 120 L61 124 Z" fill="#CB2537" />

      {/* Minimal embossed bookmark emblem on top cover */}
      <path
        d="M115 49 L132 49 L132 68 L123.5 62 L115 68 Z"
        stroke="#7C3440"
        strokeWidth="2"
        strokeLinejoin="round"
        fill="none"
        opacity="0.72"
      />
    </svg>
  );
}
