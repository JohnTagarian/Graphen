# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: studio.spec.ts >> installed local Studio lifecycle and retained results
- Location: tests/e2e/studio.spec.ts:9:1

# Error details

```
Error: page.evaluate: Error: GET /api/v1/status 401
    at eval (eval at evaluate (:370:30), <anonymous>:5:29)
    at async <anonymous>:381:23
```

# Page snapshot

```yaml
- generic [ref=e3]:
  - complementary [ref=e4]:
    - link "G graphen STUDIO" [ref=e5] [cursor=pointer]:
      - /url: "#Overview"
      - generic [ref=e6]: G
      - text: graphen
      - generic [ref=e7]: STUDIO
    - paragraph [ref=e8]: LOCAL WORKSPACE
    - navigation [ref=e9]:
      - button "Overview" [ref=e10] [cursor=pointer]
      - button "Setup" [ref=e11] [cursor=pointer]
      - button "Documents" [ref=e12] [cursor=pointer]
      - button "Activity" [ref=e13] [cursor=pointer]
      - button "Playground" [ref=e14] [cursor=pointer]
      - button "Impact" [ref=e15] [cursor=pointer]
      - button "Developer" [ref=e16] [cursor=pointer]
    - generic [ref=e17]: Runs on your machine
  - main [ref=e19]:
    - generic [ref=e20]:
      - generic [ref=e21]: Graphen workspace
      - generic [ref=e22]: ready
    - generic [ref=e23]:
      - generic [ref=e24]: GRAPHEN STUDIO / OVERVIEW
      - heading "Your knowledge, connected." [level=1] [ref=e25]
      - paragraph [ref=e26]: Prepare documents, choose the right version, and follow every answer back to its evidence.
      - generic [ref=e27]:
        - article [ref=e28]:
          - text: WORKSPACE
          - heading "ready" [level=2] [ref=e29]
          - paragraph [ref=e30]: Configure the provider and embedding model before initializing your graph.
          - button "Open setup →" [ref=e31] [cursor=pointer]
        - article [ref=e32]:
          - text: EXECUTION
          - heading "Worker online" [level=2] [ref=e33]
          - paragraph [ref=e34]: Operations run one at a time. Saved results remain available after refresh.
      - generic [ref=e35]:
        - heading "Capability checks" [level=2] [ref=e36]
        - generic [ref=e37]:
          - generic [ref=e38]:
            - generic [ref=e39]: database
            - strong [ref=e40]: ready
            - generic [ref=e41]: 2026-12-05T20:32:06.289915+00:00
          - generic [ref=e42]:
            - generic [ref=e43]: embedding
            - strong [ref=e44]: ready
            - generic [ref=e45]: 2026-12-05T20:31:57.001773+00:00
          - generic [ref=e46]:
            - generic [ref=e47]: indexes
            - strong [ref=e48]: ready
            - generic [ref=e49]: 2026-12-05T20:32:06.320480+00:00
          - generic [ref=e50]:
            - generic [ref=e51]: plugins
            - strong [ref=e52]: ready
            - generic [ref=e53]: 2026-12-05T20:32:06.305136+00:00
          - generic [ref=e54]:
            - generic [ref=e55]: provider
            - strong [ref=e56]: ready
            - generic [ref=e57]: 2026-12-05T20:31:54.391076+00:00
```