"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { startLandingMotion } from "@/lib/landing/motion";
import "./landing.css";

const STEPS: [lane: string, title: string, body: string][] = [
['When you save','It starts with a source','A link, a document, a share from your iPhone, or your browser bookmarks.'],
['When you save','It reads the page','The readable text is pulled out and the clutter is dropped.'],
['When you save','It splits the text','Long pages become short passages that can be found on their own.'],
['When you save','It understands each passage','Every passage gets an embedding, and the save gets tags.'],
['When you save','Now it is in your library','Stored privately, ready to be asked about.'],
['When you ask','Start with a question','Plain words. No folders to remember.'],
['When you ask','Your library is searched two ways','By meaning and by keywords, at the same time.'],
['When you ask','The two rankings are blended','Passages that do well in either list rise to the top.'],
['When you ask','A model judges relevance','Only passages that help with your question stay.'],
['When you ask','You get an answer you can check','Written from your sources, with numbered citations.']];

const MAP_LABEL =
  "When you save: links, documents, iPhone shares and bookmarks are read, split, embedded and tagged into your library. " +
  "When you ask: your question searches the library by meaning and keywords, results are blended and judged, and you get an answer with citations.";

export function LandingPage({ signedIn }: { signedIn: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => startLandingMotion(root.current!), []);

  const start = signedIn ? { href: "/", label: "Open your library" } : { href: "/sign-up", label: "Start your library" };

  return (
    <div className="landing" ref={root}>
      <header>
        <div className="wrap">
          <a className="brand" href="#hero" aria-label="GoldenRetriever home"><LogoMark /><span>GoldenRetriever</span></a>
          <nav>
            <a href="#how">How it works</a>
            <a href="#finding">Finding it again</a>
            <a href="https://github.com/kamlau024/GoldenRetriever">GitHub</a>
            <ThemeToggle />
            {signedIn ? null : <Link href="/sign-in" className="btn ghost small">Sign in</Link>}
            <Link href={start.href} className="btn small">{start.label}</Link>
          </nav>
        </div>
      </header>

      <main>
        <section id="hero">
          <div className="wrap" id="heroin">
            <p className="eyebrow">Your personal knowledge base</p>
            <h1>Save it once.<br />Fetch it by asking.</h1>
            <p className="lead">GoldenRetriever keeps the pages, PDFs and notes you want to come back to, then answers your questions from what you saved, with citations you can check.</p>
            <div className="actions">
              <Link href={start.href} className="btn">{start.label}</Link>
              <a className="btn ghost" href="#how">See how it works</a>
            </div>
            <div className="chat" id="herochat">
              <div className="q">Do I have any recipes for potatoes?</div>
              <div className="a">
                <p>Yes. Your saved pages include a few:</p>
                <p><b>Oven roasted potatoes</b>: lemon, garlic and herbs.<span className="c">1</span></p>
                <p><b>Scalloped potatoes</b>: thin layers in cheddar cream.<span className="c">2</span></p>
                <p><b>Potato soup</b>: one pot, with smoked paprika.<span className="c">3</span></p>
              </div>
              <p className="hint">An example answer from a library of saved recipes</p>
            </div>
          </div>
        </section>

        <section id="how" aria-label="How it works">
          <div id="stage">
            <div className="caption" id="caps">
              <div className="intro"><p className="eyebrow">How it works</p><h2>From a saved link to a cited answer</h2></div>
              {STEPS.map(([lane, title, body]) => (
                <div className="step" key={title}><p className="eyebrow">{lane}</p><h2>{title}</h2><p className="lead">{body}</p></div>
              ))}
            </div>
            <svg id="map" data-map role="img" aria-label={MAP_LABEL} />
          </div>
        </section>

        <section id="finding">
          <div className="pin">
            <div className="head"><p className="eyebrow">Finding it again</p><h2>Search, filter or just ask</h2></div>
            <div className="deck" id="deck">
              <article className="feature"><h3>One library search</h3><p>Cards narrow to the matches, best first. Numbered citations open the passage that matched.</p><div className="demo"><div className="field">potato</div><div className="row"><b>Scalloped Potatoes</b><span className="c">1</span><span className="c">2</span></div></div></article>
              <article className="feature"><h3>Tags that combine</h3><p>Every save is tagged automatically. Add tags to a search, in any order, to narrow it.</p><div className="demo"><div className="row"><span className="tag on">side-dish</span><span className="tag on">comfort-food</span><span className="tag">baking</span><span className="tag">soup</span></div><div>2 of 14 saved recipes match</div></div></article>
              <article className="feature"><h3>Chat with sources</h3><p>Ask in plain language. If nothing you saved is relevant, it says so.</p><div className="demo"><div className="row"><span className="tag">How do I fix my car’s brakes?</span></div><div>I don’t have anything saved about that.</div></div></article>
              <article className="feature"><h3>Memory you control</h3><p>Opt in to have it remember facts about you. View or delete them in Settings.</p><div className="demo"><div className="row"><span className="tag on">Cooks vegetarian on weekdays</span><span className="tag">Delete</span></div></div></article>
            </div>
            <div className="dots" id="dots" aria-hidden="true"><i /><i /><i /><i /></div>
          </div>
        </section>

        <section id="finale">
          <div className="pin">
            <div className="frame">
              <div id="plate" /><div id="ring" />
              <div id="words">
                <LogoMark className="h-14 text-[#E8B04B]" />
                <h2>Stop scrolling through bookmarks</h2>
                <p>Create a free account, save a few pages, and ask your first question.</p>
                <Link href={start.href} className="btn">{start.label}</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="wrap"><span>GoldenRetriever, an open-source project by Kam Lau. MIT license.</span><span>Next.js, Postgres with pgvector, Vercel AI Gateway.</span></div>
      </footer>
    </div>
  );
}
