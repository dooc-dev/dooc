class Dooc < Formula
  desc "Compile, preview, and edit documentation"
  homepage "https://github.com/dooc-dev/dooc"
  version "0.0.40"
  version_scheme 1

  on_macos do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.40/dooc-darwin-arm64.tar.gz"
      sha256 "3702cfd9e07979cc76edf9ad6e7ff0e96e2db362cf62812e0ad0e63cfc869d96"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.40/dooc-darwin-x64.tar.gz"
      sha256 "d0cf4f8bcc80bf1edea93865b00f030528d18a10d0a997637652d5429159e26b"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.40/dooc-linux-arm64.tar.gz"
      sha256 "8bff941f2d29a18a989669a12ccd0bfa01058f9f614992c10e89db360fdfbee2"
    end
    on_intel do
      url "https://github.com/dooc-dev/dooc/releases/download/dooc-v0.0.40/dooc-linux-x64.tar.gz"
      sha256 "2bd66360b1026705f0ec22ee9ba316fd34a6e2fadede938beff32d25809dc4db"
    end
  end

  def install
    bin.install "dooc"
  end

  test do
    assert_match "usage: dooc", shell_output("#{bin}/dooc --help")
  end
end
