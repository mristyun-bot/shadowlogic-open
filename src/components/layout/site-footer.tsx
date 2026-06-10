import type { ContactCategory } from "@/types/app-ui";

export function SiteFooter({ onOpenContact }: { onOpenContact: (category: ContactCategory) => void }) {
  const recordNumber = process.env.NEXT_PUBLIC_ICP_RECORD;

  return (
    <footer className="siteFooter" aria-label="站点底栏">
      <div className="siteFooterBrand">
        <img className="siteFooterLogo" src="/brand/shadowlogic-mark.png" alt="" aria-hidden="true" />
        <div>
          <strong>隐线</strong>
          <span>Shadow Logic</span>
        </div>
      </div>
      <p>看见语言背后的真实动机。用语音、截图和关系材料进入分析，生成可追问、可回看的认知报告。</p>
      <nav className="siteFooterLinks" aria-label="底栏链接">
        <a href="/terms" target="_blank" rel="noreferrer">用户协议</a>
        <a href="/privacy" target="_blank" rel="noreferrer">隐私政策</a>
        <button type="button" onClick={() => onOpenContact("contact")}>联系我们</button>
      </nav>
      <div className="siteFooterLegal">
        <small>© 2026 Shadow Logic / 隐线。非医学诊断，非法律判断。AI 生成内容仅供理解材料中的可观察模式。</small>
        {recordNumber ? (
          <a className="siteFooterRecord" href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">
            {recordNumber}
          </a>
        ) : null}
      </div>
    </footer>
  );
}
