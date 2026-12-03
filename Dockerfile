FROM node:22-bookworm-slim
WORKDIR /app
COPY --chown=node:node . /app
USER node
ENV CHANNEL_LAB_DATA_DIR=/home/node/.channel-lab
EXPOSE 8765
CMD ["npm","start"]
