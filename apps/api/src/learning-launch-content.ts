export const launchTracks = [
  {
    "role": "Frontend Developer",
    "description": "Build and test an accessible results screen with reliable API states.",
    "courses": [
      {
        "id": "accessible-ui",
        "title": "Design a keyboard-accessible interface",
        "skill": "Accessibility",
        "skills": [
          "Accessibility",
          "HTML"
        ],
        "second": "Test and fix a keyboard flow",
        "exercise": "Create a dialog with a labelled heading and Cancel button. Record where focus starts, how Escape dismisses it, and where focus returns.",
        "slides": [
          [
            "Start with a real keyboard task",
            "Can I open, use and close the dialog without a mouse?",
            "Start with a task, not a checklist. Open the results filter using the keyboard. Can you tell where focus is, change the filter, and get back to the same trigger?"
          ],
          [
            "Use native controls",
            "Button → labelled dialog → first useful control",
            "A native button already handles Enter and Space. When the dialog opens, give it an accessible name and move focus to the first useful control."
          ],
          [
            "Close the loop",
            "Escape closes. Focus returns to the trigger.",
            "Test closing with Escape and with Cancel. In both cases focus should return to the filter button. Write down the expected and observed result for each test."
          ]
        ],
        "bank": [
          [
            "What should open the filter dialog?",
            [
              "A native button with a clear name",
              "A click-only div",
              "An unlabelled image"
            ],
            0
          ],
          [
            "Where should focus go after closing?",
            [
              "The top of the whole page",
              "The control that opened the dialog",
              "The address bar"
            ],
            1
          ],
          [
            "Which test gives evidence of keyboard support?",
            [
              "A screenshot of the page",
              "The number of CSS rules",
              "Expected and observed results for Tab, Enter and Escape"
            ],
            2
          ],
          [
            "What makes the dialog understandable to assistive technology?",
            [
              "An accessible name that describes its purpose",
              "A decorative border",
              "A larger shadow"
            ],
            0
          ]
        ]
      },
      {
        "id": "react-data",
        "title": "Build a reliable React results screen",
        "skill": "React",
        "skills": [
          "React",
          "TypeScript"
        ],
        "second": "Handle stale requests and retries",
        "exercise": "Build a results screen with loading, success, empty and failure states. Simulate a slow first request and a fast second one. Verify that only the second result appears.",
        "slides": [
          [
            "Make each network state explicit",
            "Loading · Results · Empty · Retry",
            "A request is not just success or failure. A result with no items needs an empty state. A failed request should keep the search term and give the user a way to retry."
          ],
          [
            "Handle responses arriving out of order",
            "Search A (slow) → Search B (fast) → only show B",
            "If the user changes the query, a slower response can arrive late. Cancel the previous request, or check that the response still belongs to the active query."
          ],
          [
            "Prove the behavior",
            "Throttle responses. Record the sequence.",
            "Use the network tools to slow one request and trigger a second search. Confirm that the latest results stay visible and that retry uses the same search term."
          ]
        ],
        "bank": [
          [
            "How should a successful response with no rows appear?",
            [
              "As a connection error",
              "As an empty results state",
              "As an endless loading indicator"
            ],
            1
          ],
          [
            "How do you keep a slow earlier search from replacing newer results?",
            [
              "Accept every response",
              "Clear the page on every response",
              "Cancel the earlier request or verify the active query"
            ],
            2
          ],
          [
            "What should Retry preserve?",
            [
              "The failed query and filters",
              "Only the page title",
              "Nothing from the previous request"
            ],
            0
          ],
          [
            "Which test catches a stale response?",
            [
              "Send two requests and make the first finish last",
              "Test only with no network latency",
              "Refresh before the second request returns"
            ],
            0
          ]
        ],
        "project": {
          "title": "Accessible results explorer",
          "criteria": [
            "Represent loading, empty, error and success with usable controls.",
            "Demonstrate that stale searches cannot replace newer results.",
            "Document keyboard navigation, visible focus and recovery."
          ],
          "tags": [
            "React",
            "TypeScript",
            "Accessibility"
          ],
          "example": "In a small event directory, searching for “design” returned newer results before a slow “data” request. I kept the latest search active, tested retry on a simulated failure, and documented the keyboard path from the search input to the results.",
          "starter": [
            "Start with a fixed list of five items and a search input.",
            "Add two controllable delays to simulate out-of-order responses.",
            "Record outcomes for four request states and three keyboard interactions."
          ]
        }
      }
    ]
  },
  {
    "role": "Product Designer",
    "description": "Turn usability observations into a prototype change and show the evidence.",
    "courses": [
      {
        "id": "usability-study",
        "title": "Run an evidence-led usability study",
        "skill": "User research",
        "skills": [
          "User research",
          "Product design"
        ],
        "second": "Turn observations into testable findings",
        "exercise": "Write one neutral task, run a practice session with consent, and capture an observation and a separate interpretation.",
        "slides": [
          [
            "Choose a decision to inform",
            "Can participants find a suitable event and register?",
            "Before writing a test, choose a decision: should we change how people find and register for events? Write down what you would need to observe to make that decision."
          ],
          [
            "Write a neutral task",
            "Find an event that fits your schedule.",
            "Ask someone to find an event that fits their schedule. Avoid naming the filter or telling them where to click. Collect consent and let the participant describe what they expected."
          ],
          [
            "Capture behavior before interpreting",
            "Observed: paused at dates. Hypothesis: date labels are unclear.",
            "Record the action and the context before guessing the cause. Then turn the hypothesis into a change you can test in the next prototype."
          ]
        ],
        "bank": [
          [
            "Which task prompt is neutral?",
            [
              "Use the calendar filter",
              "Find an event that fits your schedule",
              "Click the date control first"
            ],
            1
          ],
          [
            "Which note is an observation?",
            [
              "The user preferred our competitor",
              "The navigation is bad",
              "The participant paused at the date labels twice"
            ],
            2
          ],
          [
            "When should you choose the design decision to investigate?",
            [
              "Before running sessions",
              "After choosing the final design",
              "Only if the first session fails"
            ],
            0
          ],
          [
            "What should follow an interpretation?",
            [
              "A claim that it is true in every case",
              "A testable hypothesis tied to the observed behavior",
              "A change to every screen"
            ],
            1
          ]
        ]
      },
      {
        "id": "prototype-testing",
        "title": "Test a focused prototype in Figma",
        "skill": "Figma",
        "skills": [
          "Figma",
          "Product design",
          "User research"
        ],
        "second": "Document what the next iteration changes",
        "exercise": "Create two prototype variants of one important interaction, run a short task, and document what changed and what you would test next.",
        "slides": [
          [
            "Choose one uncertainty",
            "Do people understand which dates are still available?",
            "Choose the biggest uncertainty. For this exercise, the question is whether people can tell which dates are still available. Build just enough of the flow to test it."
          ],
          [
            "Keep the comparison fair",
            "Same task. Same data. One changed interaction.",
            "Create two prototype variants with identical sample dates. Change only how availability is displayed. Give both variants the same task and record correct selections and hesitations."
          ],
          [
            "Describe the next decision",
            "Evidence → change → what remains uncertain",
            "Summarize what participants did and which change it supports. Keep your next question visible. A small practice test can guide iteration without supporting broad claims about every user."
          ]
        ],
        "bank": [
          [
            "How much of the flow should the test prototype cover?",
            [
              "Every page in the product",
              "The relevant interaction and its immediate context",
              "Only the welcome screen"
            ],
            1
          ],
          [
            "What makes two prototype variants easier to compare?",
            [
              "Use a different task for each",
              "Change the wording, layout and sample data together",
              "Keep the task and data fixed and change one interaction"
            ],
            2
          ],
          [
            "What should a prototype report include?",
            [
              "Observations, the decision they support, and the next question",
              "Only the final screenshot",
              "Only the tools used"
            ],
            0
          ],
          [
            "Why define a question before prototyping?",
            [
              "To choose the prettiest layout first",
              "To know what you need to observe",
              "To skip gathering evidence"
            ],
            1
          ]
        ],
        "project": {
          "title": "Evidence-led event booking redesign",
          "criteria": [
            "Use a neutral task and separate observations from interpretation.",
            "Build a focused interactive prototype with two comparable variants.",
            "Explain the design decision and what you would validate next."
          ],
          "tags": [
            "User research",
            "Figma",
            "Product design"
          ],
          "example": "Participants hesitated over mixed date labels, so I compared an explicit “Available” label with the original dates using the same booking task. I chose the clearer label for the next iteration and planned a test with a larger, more varied group.",
          "starter": [
            "Pick a booking flow and write down one unanswered decision.",
            "Use synthetic dates that cover available and unavailable states.",
            "Record the observation, interpretation, decision and next test."
          ]
        }
      }
    ]
  },
  {
    "role": "Data Analyst",
    "description": "Use SQL to define a metric, validate it and explain the decision it supports.",
    "courses": [
      {
        "id": "sql-aggregation",
        "title": "Measure activation with SQL",
        "skill": "SQL",
        "skills": [
          "SQL",
          "Analytics"
        ],
        "second": "Validate the denominator and output grain",
        "exercise": "Use a toy event table to count activated members weekly. Write down the output grain and verify the result against a hand-worked example.",
        "slides": [
          [
            "Decide what one row means",
            "Input: one event per row. Output: one week per row.",
            "The source table contains one event per row. The report needs one row per week. Write down that change in grain before selecting fields or joining another table."
          ],
          [
            "Count people at the right grain",
            "One member can generate many events.",
            "A member may finish onboarding more than once. Count distinct member identifiers within the week, and define which event qualifies as activation."
          ],
          [
            "Validate with a small example",
            "Two completion events from one member count once.",
            "Work through a few rows by hand, including a duplicate event and a missing completion. Check the result against the query before adding it to a dashboard."
          ]
        ],
        "bank": [
          [
            "What does the grain of the report describe?",
            [
              "What one output row represents",
              "The database name",
              "The color of the result table"
            ],
            0
          ],
          [
            "What prevents duplicated events from counting the same member twice?",
            [
              "Counting every row",
              "Sorting by timestamp",
              "Counting distinct member IDs at the reporting grain"
            ],
            2
          ],
          [
            "Which comparison helps validate the query?",
            [
              "A hand-worked example including duplicates",
              "A screenshot of SQL keywords",
              "The length of the query"
            ],
            0
          ],
          [
            "What should be defined before calculating the metric?",
            [
              "The chart colors",
              "The qualifying event, denominator and reporting window",
              "The final export file name"
            ],
            1
          ]
        ]
      },
      {
        "id": "decision-dashboard",
        "title": "Explain a metric with a decision-ready dashboard",
        "skill": "Data visualization",
        "skills": [
          "Data visualization",
          "Analytics",
          "SQL"
        ],
        "second": "Review clarity and uncertainty before sharing",
        "exercise": "Create one chart showing weekly activation. Explain the denominator, time range and one action the reader can take.",
        "slides": [
          [
            "Start with the reader’s decision",
            "Which onboarding change should we investigate?",
            "A dashboard should serve a specific decision. For this example, the product team needs to decide where to investigate a change in weekly onboarding activation."
          ],
          [
            "Show the metric and its denominator",
            "28 of 70 eligible sign-ups activated this week.",
            "Display the rate and the counts behind it. Show the week dates and label which sign-ups qualify. A similar percentage from a much smaller group may need more context."
          ],
          [
            "Make uncertainty visible",
            "Label unusual weeks. Add one next action.",
            "If the week is incomplete, label it. If a change looks important, propose a focused next step, such as segmenting the affected week by device before drawing a conclusion."
          ]
        ],
        "bank": [
          [
            "Who should shape how the dashboard is organized?",
            [
              "The person who will make a decision from it",
              "The color palette vendor",
              "The person with the most charts"
            ],
            0
          ],
          [
            "What helps readers interpret 40% activation?",
            [
              "The underlying counts and time period",
              "A larger number label only",
              "A second decorative chart"
            ],
            0
          ],
          [
            "How should you show an incomplete week?",
            [
              "Hide the time axis",
              "Label it clearly until the window closes",
              "Treat it as complete"
            ],
            1
          ],
          [
            "What makes the dashboard actionable?",
            [
              "Adding as many metrics as possible",
              "Avoiding uncertainty",
              "A concrete next step tied to an observation"
            ],
            2
          ]
        ],
        "project": {
          "title": "Weekly activation analysis",
          "criteria": [
            "Use a repeatable query with the correct grain and a tested denominator.",
            "Visualize the trend with clearly labelled counts and time windows.",
            "Explain uncertainty and recommend a next decision or test."
          ],
          "tags": [
            "SQL",
            "Data visualization",
            "Analytics"
          ],
          "example": "I counted distinct activated members each week, kept a hand-checked fixture for duplicates, and showed the eligible sign-ups under each point. I labelled the latest partial week and proposed checking mobile onboarding before attributing the change to a release.",
          "starter": [
            "Start with a table of date, member ID and event type.",
            "Define the eligible cohort and build a six-row fixture with duplicates.",
            "Chart completed weeks and include one decision and one caveat."
          ]
        }
      }
    ]
  }
] as const;
