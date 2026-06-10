import { useEffect, useRef, useState } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { Icon } from "@/components/shared/app-icon";
import type { ContactCategory } from "@/types/app-ui";

export function StartView({
  loading,
  onStartSelf,
  onStartRelationship,
  onOpenContact,
}: {
  loading: boolean;
  onStartSelf: () => void;
  onStartRelationship: () => void;
  onOpenContact: (category: ContactCategory) => void;
}) {
  const landingRef = useRef<HTMLElement | null>(null);
  const sectionRefs = useRef<Array<HTMLElement | null>>([]);
  const activePageRef = useRef(0);
  const transitionLockRef = useRef(false);
  const transitionTimeoutRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const lastWheelAtRef = useRef(0);
  const [activePage, setActivePage] = useState(0);
  const [scrollDirection, setScrollDirection] = useState<"next" | "prev">(
    "next",
  );

  useEffect(() => {
    const sections = sectionRefs.current.filter(Boolean) as HTMLElement[];
    if (!sections.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const nextIndex = sections.indexOf(visible.target as HTMLElement);
        if (nextIndex >= 0 && !transitionLockRef.current) {
          activePageRef.current = nextIndex;
          setActivePage(nextIndex);
        }
      },
      { root: null, threshold: [0.42, 0.58, 0.72] },
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const sections = sectionRefs.current.filter(Boolean) as HTMLElement[];
    if (!sections.length) return;

    const pagingMediaQuery = window.matchMedia("(min-width: 981px)");

    function isOverlayOpen() {
      return Boolean(
        document.querySelector(".authModal, .contactModal, .historyPanel"),
      );
    }

    function getNearestSectionIndex() {
      const center = window.innerHeight * 0.48;
      let nearestIndex = activePageRef.current;
      let nearestDistance = Number.POSITIVE_INFINITY;
      sections.forEach((section, index) => {
        const rect = section.getBoundingClientRect();
        const distance = Math.abs(rect.top + rect.height * 0.5 - center);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });
      return nearestIndex;
    }

    function getActiveSectionIndex() {
      const activeIndex = activePageRef.current;
      const activeSection = sections[activeIndex];
      if (!activeSection) return getNearestSectionIndex();

      const distanceFromTop = Math.abs(activeSection.getBoundingClientRect().top);
      if (distanceFromTop <= window.innerHeight * 0.72) {
        return activeIndex;
      }
      return getNearestSectionIndex();
    }

    function setPagingRenderMode(active: boolean) {
      document.documentElement.dataset.homePaging = active ? "true" : "false";
      window.dispatchEvent(
        new CustomEvent("shadowlogic:home-paging", { detail: { active } }),
      );
    }

    function snapToPage(index: number, direction: "next" | "prev") {
      const target = sections[index];
      if (!target) return;
      if (transitionTimeoutRef.current) {
        window.clearTimeout(transitionTimeoutRef.current);
      }
      transitionLockRef.current = true;
      setPagingRenderMode(true);
      setScrollDirection(direction);
      activePageRef.current = index;
      setActivePage(index);
      const targetTop = target.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: targetTop, left: 0, behavior: "smooth" });
      transitionTimeoutRef.current = window.setTimeout(() => {
        transitionLockRef.current = false;
        setPagingRenderMode(false);
        transitionTimeoutRef.current = null;
      }, 780);
    }

    function onWheel(event: WheelEvent) {
      if (!pagingMediaQuery.matches) return;
      if (isOverlayOpen()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-native-scroll]")) {
        return;
      }

      if (transitionLockRef.current) {
        event.preventDefault();
        return;
      }

      if (Math.abs(event.deltaY) < 8) return;

      const direction = event.deltaY > 0 ? "next" : "prev";
      const currentIndex = getActiveSectionIndex();
      const nextIndex =
        direction === "next"
          ? Math.min(currentIndex + 1, sections.length - 1)
          : Math.max(currentIndex - 1, 0);
      if (nextIndex === currentIndex) {
        wheelAccumRef.current = 0;
        return;
      }

      event.preventDefault();
      const now = window.performance.now();
      if (now - lastWheelAtRef.current > 260) {
        wheelAccumRef.current = 0;
      }
      lastWheelAtRef.current = now;
      wheelAccumRef.current += event.deltaY;

      if (
        (direction === "next" && wheelAccumRef.current < 48) ||
        (direction === "prev" && wheelAccumRef.current > -48)
      ) {
        return;
      }

      wheelAccumRef.current = 0;
      snapToPage(nextIndex, direction);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (!pagingMediaQuery.matches) return;
      if (isOverlayOpen() || transitionLockRef.current) return;
      if (
        event.key !== "PageDown" &&
        event.key !== "PageUp" &&
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp"
      ) {
        return;
      }
      const currentIndex = getActiveSectionIndex();
      const direction =
        event.key === "PageDown" || event.key === "ArrowDown"
          ? "next"
          : "prev";
      const nextIndex =
        direction === "next"
          ? Math.min(currentIndex + 1, sections.length - 1)
          : Math.max(currentIndex - 1, 0);
      if (nextIndex === currentIndex) return;
      event.preventDefault();
      snapToPage(nextIndex, direction);
    }

    function onPagingMediaChange() {
      if (!pagingMediaQuery.matches) {
        transitionLockRef.current = false;
        wheelAccumRef.current = 0;
        if (transitionTimeoutRef.current) {
          window.clearTimeout(transitionTimeoutRef.current);
          transitionTimeoutRef.current = null;
        }
        setPagingRenderMode(false);
      }
    }

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    pagingMediaQuery.addEventListener("change", onPagingMediaChange);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      pagingMediaQuery.removeEventListener("change", onPagingMediaChange);
      if (transitionTimeoutRef.current) {
        window.clearTimeout(transitionTimeoutRef.current);
        transitionTimeoutRef.current = null;
      }
      setPagingRenderMode(false);
    };
  }, []);

  return (
    <section
      ref={landingRef}
      className="homeLanding"
      data-active-page={activePage}
      data-scroll-direction={scrollDirection}
    >
      <div
        ref={(node) => {
          sectionRefs.current[0] = node;
        }}
        className="homeHero homePageSection"
        data-page-index="0"
      >
        <div className="homeHeroCopy">
          <p className="eyebrow">Shadow Logic / 隐线</p>
          <h2>看见语言背后的真实动机</h2>
          <p>
            用语音、截图和关系材料进入分析。系统会围绕材料里的表达、证据、反证和关系边界，给出一份可追问、可回看的报告。
          </p>
          <div className="homeHeroTags" aria-label="产品输入方式">
            <span>语音</span>
            <span>截图</span>
            <span>关系材料</span>
          </div>
        </div>
      </div>

      <section
        ref={(node) => {
          sectionRefs.current[1] = node;
        }}
        className="homeEntrySection homePageSection"
        aria-labelledby="home-entry-title"
        data-page-index="1"
      >
        <div className="homeEntryHeader">
          <p className="eyebrow">Entry Point</p>
          <h2 id="home-entry-title">选择分析入口</h2>
        </div>
        <div className="homeEntryGrid" aria-label="选择分析入口">
          <button className="homeEntryCard" disabled={loading} onClick={onStartSelf} type="button">
            <span className="entryIndex"><Icon name="brain" />01</span>
            <span className="homeEntryBody">
              <strong>看见自己的逻辑</strong>
              <small>连续情境题、分段语音作答、目的化报告、报告追问。</small>
            </span>
            <em className="homeEntryAction">进入测评 <Icon name="arrow" /></em>
          </button>
          <button className="homeEntryCard" disabled={loading} onClick={onStartRelationship} type="button">
            <span className="entryIndex"><Icon name="relationship" />02</span>
            <span className="homeEntryBody">
              <strong>看清一段关系</strong>
              <small>上传聊天截图、电话录音或混合材料，核对后生成关系结构报告。</small>
            </span>
            <em className="homeEntryAction">建立案件 <Icon name="arrow" /></em>
          </button>
        </div>

        <p className="homeBoundary">非医学诊断、非法律判断。只分析本次输入和材料中的可观察模式。</p>
      </section>

      <section
        ref={(node) => {
          sectionRefs.current[2] = node;
        }}
        className="homeFooterSection homePageSection"
        data-page-index="2"
      >
        <SiteFooter onOpenContact={onOpenContact} />
      </section>
    </section>
  );
}
