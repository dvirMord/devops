FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
WORKDIR /app
# ffprobe and ffmpeg read the recordings and the live pictures
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
EXPOSE 5200
ENV ASPNETCORE_HTTP_PORTS=5200
ENV ASPNETCORE_ENVIRONMENT=Development

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY ["archive-service.csproj", "./"]
RUN dotnet restore "./archive-service.csproj"
COPY . .
RUN dotnet publish "archive-service.csproj" -c Release -o /app/publish /p:UseAppHost=false

FROM base AS final
WORKDIR /app
COPY --from=build /app/publish .

ENTRYPOINT ["dotnet", "archive-service.dll"]
