import Boot from "@/components/Boot";
import Contact from "@/components/Contact";
import Hero from "@/components/Hero";
import Lab from "@/components/Lab";
import Micro from "@/components/Micro";
import Nav from "@/components/Nav";
import Scroll from "@/components/Scroll";
import Senbon from "@/components/Senbon";
import Stack from "@/components/Stack";
import Terminal from "@/components/Terminal";
import Voices from "@/components/Voices";
import Work from "@/components/Work";
import World from "@/components/World";

export default function Home() {
  return (
    <>
      <Boot />
      <Nav />
      <World />
      <Scroll />
      <Micro />
      <main>
        <Hero />
        <Stack />
        <Work />
        <Voices />
        <Terminal />
        <Lab />
        <Contact />
      </main>
      <Senbon />
    </>
  );
}
