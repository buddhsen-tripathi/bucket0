export const faqCategories = [
  {
    title: "Getting Started",
    questions: [
      {
        question: "How do I connect my S3 bucket?",
        answer:
          "Simply go to the dashboard, click 'Add Bucket', and enter your S3 credentials. Your credentials are encrypted at rest and never leave the server.",
      },
      {
        question: "Can I use my own buckets alongside Bucket0 storage?",
        answer:
          "Yes. Every plan can connect buckets from AWS S3, Cloudflare R2, Backblaze, DigitalOcean, Azure or MinIO and browse them next to your Bucket0 storage.",
      },
      {
        question: "Do I pay extra for teams or the S3 API?",
        answer:
          "No. The S3 API, external buckets and AgentBucket are included in every plan, within its limits. Teams start on Starter: members share the owner's storage instead of paying per seat, and Pro and Scale add team chat.",
      },
      {
        question: "What is S3 API access?",
        answer:
          "S3 API lets you access your Bucket0 storage using standard S3-compatible tools like AWS CLI, SDKs, and apps like Cyberduck.",
      },
      {
        question: "What is AgentBucket+?",
        answer:
          "AgentBucket is storage built for AI agents: they save, list, read, and delete files through a simple API or one-click MCP connector. On paid plans it becomes AgentBucket+, where files are automatically indexed so agents recall them by meaning across sessions, not just by filename.",
      },
      {
        question: "Which agents can use Bucket0?",
        answer:
          "Claude, ChatGPT, Cursor and any other client that supports MCP connectors can add https://mcp.bucket0.com/mcp and sign in with your Bucket0 account. For your own agents, create a key in the dashboard and call the REST API.",
      },
    ],
  },
  {
    title: "Security & Privacy",
    questions: [
      {
        question: "Will my data be used to train AI models?",
        answer:
          "No. We guarantee that your data will never be used to train AI models. Your files are yours alone.",
      },
      {
        question: "How are my credentials stored?",
        answer:
          "Your S3 credentials are encrypted with AES before being stored in our database. They are only decrypted server-side when needed for operations.",
      },
      {
        question: "Is my data encrypted?",
        answer:
          "Yes. Every file is encrypted with AES before it is stored, and data in transit is protected with TLS.",
      },
      {
        question: "Can I run Bucket0 myself?",
        answer:
          "Yes. The code is open source under AGPL-3.0 on GitHub and runs on Cloudflare Workers, so you can deploy your own copy.",
      },
    ],
  },
];
