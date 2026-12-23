// Original 07 choreography. A single clock draws only within this demo so a seek
// produces the same frame as playback without re-rendering the landing page.
const end = 7900
const stops = [0, 2120, 4630, 5560, 6570, end]

export function connectWalkthrough(container: HTMLElement, t: (key: string) => string) {
  const $ = (selector: string) => container.querySelector<HTMLElement>(selector)!
  const all = (selector: string) => Array.from(container.querySelectorAll<HTMLElement>(selector))
  const steps = all("nav button"), labels = all(".fieldname"), fields = all(".value"), targets = all(".compact b")
  const scrub = container.querySelector<HTMLInputElement>(".track input")!
  const toggle = $(".toggle"), track = $(".track"), output = $("output")
  const checkmark = $(".received path")
  const reduce = matchMedia("(prefers-reduced-motion: reduce)")
  const cleanup = new AbortController()
  const options = { signal: cleanup.signal }
  let time = 0, frame = 0, origin = 0, lastState = -1
  let inView = false, running = false

  const cap = (n: number) => Math.max(0, Math.min(n, 1))
  const progress = (at: number, dur: number) => cap((time - at) / dur)
  const ease = (t: number) => 1 - Math.pow(1 - t, 3)
  const enter = (at: number, d: number) => ease(progress(at, d))
  const exit = (at: number, d: number) => Math.pow(progress(at, d), 2)
  const mix = (x: number, y: number, p: number) => x + (y - x) * p
  const nodes = new Map<string, HTMLElement>()
  function show(sel: string, alpha: number, y = 0, scale = 1) {
    if (!nodes.has(sel)) nodes.set(sel, $(sel))
    const s = nodes.get(sel)!.style
    s.opacity = String(cap(alpha))
    s.transform = 'translateY(' + y.toFixed(2) + 'px) scale(' + scale.toFixed(4) + ')'
  }
  function press(sel: string, alpha: number, at: number, y = 0) {
    const down = progress(at, 85) - enter(at + 85, 160)
    show(sel, alpha, y, 1 - .038 * down)
  }
  const dots = all('.code b')
  let positions: number[][] = [], lift = 0, previousStep = -1
  function measure() {
    const root = $('.surface').getBoundingClientRect()
    positions = labels.map((label, i) => {
      const a = label.getBoundingClientRect(), b = targets[i].getBoundingClientRect()
      return [a.left - root.left, a.bottom - root.top + 2, b.left - root.left, b.top - root.top]
    })
    lift = $('.person').offsetTop - $('.compact').offsetHeight - 12
    draw()
  }
  function draw() {
    const f = enter(1280, 440), open = enter(2590, 350), arrive = enter(5870, 270)
    const state = time < 1550 ? 0 : time < 2780 ? 1 : time < 5100 ? 2 : time < 5970 ? 3 : time < 6890 ? 4 : 5
    const step = time < 2530 ? 0 : time < 5870 ? 1 : 2
    steps.forEach((b, i) => {
      if (step === previousStep) return
      if (i === step) b.setAttribute('aria-current', 'step')
      else b.removeAttribute('aria-current')
      b.classList.toggle('done', i < step)
    })
    previousStep = step
    show('.form', 1 - enter(1190, 100))
    press('.find', 1 - exit(1250, 160), 1110)
    fields.forEach((field, i) => {
      const text = targets[i].textContent ?? ""
      const fill = progress([100, 475, 825][i], [325, 275, 75][i])
      const str = fill === 0 ? (field.dataset.placeholder ?? "") : text.slice(0, i === 2 ? text.length : Math.ceil(fill * text.length))
      if (field.textContent !== str) field.textContent = str
      field.classList.toggle('placeholder', fill === 0)
      field.classList.toggle('typing', i < 2 && fill > 0 && fill < 1)
      const [x0, y0, x1, y1] = positions[i]
      field.style.transform = 'translate(' + mix(x0, x1, f) + 'px,' + mix(y0, y1, f) + 'px)'
    })
    show('.compact', enter(1520, 170))
    const chosen = enter(1490, 270), remove = exit(2410, 145)
    show('.match', chosen - remove, 10 * (1 - chosen) - 8 * remove)
    const person = enter(1550, 280)
    show('.person', person, 14 * (1 - person) - open * lift)
    const action = enter(1600, 260)
    press('.message', action - remove, 2320, 10 * (1 - action))
    show('.chat', 1 - exit(5760, 210), -15 * arrive)
    const question = enter(2810, 240), reply = enter(3590, 240)
    show('.you', question, 10 * (1 - question), .975 + .025 * question)
    show('.reply', reply, 10 * (1 - reply), .975 + .025 * reply)
    const agree = enter(4050, 245)
    press('.confirm', agree - exit(4930, 140), 4790, 8 * (1 - agree))
    const paired = enter(5060, 230)
    show('.status', paired - exit(5760, 190), 6 * (1 - paired) - 8 * arrive)
    show('.recv', arrive, 10 * (1 - arrive))
    const reveal = enter(5970, 190), resolve = enter(6880, 265)
    show('.handoff', reveal - exit(6780, 140), 7 * (1 - reveal))
    dots.forEach((dot, i) => { dot.style.opacity = String(enter(6070 + i * 52, 115)) })
    show('.received', resolve, 8 * (1 - resolve), .975 + .025 * resolve)
    checkmark.style.strokeDashoffset = String(1 - enter(7020, 270))
    scrub.value = String(time)
    track.style.setProperty("--p", String(time / end))
    const seconds = time === end ? 8 : Math.floor(time / 1000)
    const clock = "0:0" + seconds + " / 0:08"
    if (output.textContent !== clock) output.textContent = clock
    if (state !== lastState) {
      lastState = state
      $(".narration").textContent = t("demo.scene" + state)
    }
    const description = clock + " " + t("demo.scene" + state)
    if (scrub.getAttribute("aria-valuetext") !== description) scrub.setAttribute("aria-valuetext", description)
    if (reduce.matches) {
      const index = stops.indexOf(time)
      $(".prev").toggleAttribute("disabled", index <= 0)
      $(".next").textContent = t(index === stops.length - 1 ? "demo.restart" : "browse.next")
      $(".count").textContent = (index + 1) + " / " + stops.length
    }
  }

  function tick(now: number) {
    time = Math.min(end, Math.max(0, now - origin))
    draw()
    if (time < end) frame = requestAnimationFrame(tick)
    else { running = false; sync() }
  }

  function sync() {
    cancelAnimationFrame(frame)
    if (inView && !document.hidden && running) {
      origin = performance.now() - time
      frame = requestAnimationFrame(tick)
    }
    toggle.setAttribute("aria-label", t(running ? "demo.pause" : time === end ? "demo.replay" : "demo.play"))
    toggle.dataset.playing = String(running)
  }

  function seek(ms: number, play = false) {
    time = ms
    running = play && !reduce.matches
    draw()
    sync()
  }

  function preference() {
    $(".manual").hidden = !reduce.matches
    $(".transport").hidden = reduce.matches
    seek(0, !reduce.matches)
  }

  toggle.addEventListener("click", () => seek(time === end ? 0 : time, !running), options)
  $(".again").addEventListener("click", () => seek(0, true), options)
  scrub.addEventListener("input", () => seek(scrub.valueAsNumber), options)
  steps.forEach((button, i) => button.addEventListener("click", () => seek(stops[[1, 2, 4][i]]), options))
  $(".prev").addEventListener("click", () => seek(stops[Math.max(0, stops.indexOf(time) - 1)]), options)
  $(".next").addEventListener("click", () => seek(stops[(stops.indexOf(time) + 1) % stops.length]), options)
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting && entry.intersectionRatio >= .35
    sync()
  }, { threshold: .35 })
  const resize = new ResizeObserver(measure)
  observer.observe($(".screen"))
  resize.observe($(".screen"))
  document.addEventListener("visibilitychange", sync, options)
  reduce.addEventListener("change", preference, options)
  measure()
  preference()
  document.fonts.ready.then(() => { if (!cleanup.signal.aborted) measure() })

  return () => {
    cleanup.abort()
    cancelAnimationFrame(frame)
    observer.disconnect()
    resize.disconnect()
  }
}
